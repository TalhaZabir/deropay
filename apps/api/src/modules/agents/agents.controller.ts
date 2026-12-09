import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { normalizeBdPhone, parseAmountToMinorUnits, Role, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('agents & cash-in/cash-out')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class AgentsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Get('agents/nearby')
  async findAgents(@Query('location') location?: string, @Query('agentCode') agentCode?: string) {
    const params: any[] = [];
    const clauses: string[] = [`a.verification_status = 'APPROVED'`];
    if (agentCode) {
      params.push(agentCode.trim().toUpperCase());
      clauses.push(`UPPER(a.agent_code) = $${params.length}`);
    }
    if (location) {
      params.push(`%${location.trim()}%`);
      clauses.push(
        `(a.location ILIKE $${params.length} OR al.division ILIKE $${params.length} OR al.district ILIKE $${params.length} OR al.thana_area ILIKE $${params.length} OR al.address_line ILIKE $${params.length})`,
      );
    }

    const res = await this.db.query(
      `SELECT DISTINCT a.agent_id, a.agent_code, a.location, u.full_name AS agent_name, u.phone_number,
              al.division, al.district, al.thana_area, al.address_line, al.operating_hours
       FROM agents a
       JOIN users u ON u.user_id = a.user_id
       LEFT JOIN agent_locations al ON al.agent_id = a.agent_id AND al.is_active = TRUE
       WHERE ${clauses.join(' AND ')}
       ORDER BY a.agent_code ASC LIMIT 30`,
      params,
    );
    return { items: res.rows };
  }

  @Post('agents/register')
  async registerAgent(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      location: string;
      division?: string;
      district?: string;
      thanaArea?: string;
      addressLine?: string;
    },
  ) {
    const existing = await this.db.query('SELECT agent_id FROM agents WHERE user_id = $1', [user.userId]);
    if (existing.rows[0]) {
      throw new ConflictException('User already has an agent profile');
    }

    const code = `AGT-${Math.floor(100000 + Math.random() * 900000)}`;
    const agent = await this.db.withTransaction(async (client) => {
      const res = await client.query<{ agent_id: string }>(
        `INSERT INTO agents (user_id, agent_code, location, verification_status)
         VALUES ($1, $2, $3, 'PENDING') RETURNING *`,
        [user.userId, code, body.location.trim()],
      );
      const a = res.rows[0];
      if (body.division && body.district && body.thanaArea) {
        await client.query(
          `INSERT INTO agent_locations (agent_id, division, district, thana_area, address_line)
           VALUES ($1, $2, $3, $4, $5)`,
          [a.agent_id, body.division, body.district, body.thanaArea, body.addressLine || body.location],
        );
      }
      return a;
    });
    return agent;
  }

  @Roles(Role.AGENT)
  @Get('agents/dashboard')
  async agentDashboard(@CurrentUser() user: AuthUserContext) {
    const agentRes = await this.db.query(
      `SELECT a.*, w.wallet_id, w.balance AS available_liquidity, w.currency
       FROM agents a
       JOIN wallets w ON w.user_id = a.user_id AND w.currency = 'BDT'
       WHERE a.user_id = $1`,
      [user.userId],
    );
    const agent = agentRes.rows[0];
    if (!agent) throw new NotFoundException('Agent profile not found');

    const [stats, commissions, recentTxns, liquidityLogs] = await Promise.all([
      this.db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN txn_type = 'CASH_IN' AND status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS total_cash_in,
           COALESCE(SUM(CASE WHEN txn_type = 'CASH_OUT' AND status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS total_cash_out,
           COALESCE(SUM(CASE WHEN txn_time >= date_trunc('day', NOW()) AND status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS today_volume,
           COUNT(CASE WHEN status = 'SUCCESSFUL' THEN 1 END) AS total_count
         FROM transactions WHERE agent_id = $1`,
        [agent.agent_id],
      ),
      this.db.query(
        `SELECT COALESCE(SUM(commission_amount), 0) AS total_commission,
                COALESCE(SUM(CASE WHEN created_at >= date_trunc('month', NOW()) THEN commission_amount ELSE 0 END), 0) AS monthly_commission
         FROM agent_commissions WHERE agent_id = $1`,
        [agent.agent_id],
      ),
      this.db.query(
        `SELECT t.transaction_id, t.reference_no, t.txn_type, t.amount, t.fee, t.status, t.txn_time,
                COALESCE(ru.full_name, su.full_name) AS customer_name,
                COALESCE(ru.phone_number, su.phone_number) AS customer_phone
         FROM transactions t
         LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
         LEFT JOIN users su ON su.user_id = sw.user_id
         LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
         LEFT JOIN users ru ON ru.user_id = rw.user_id
         WHERE t.agent_id = $1
         ORDER BY t.txn_time DESC LIMIT 25`,
        [agent.agent_id],
      ),
      this.db.query(
        'SELECT * FROM agent_liquidity_logs WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 20',
        [agent.agent_id],
      ),
    ]);

    return {
      agent,
      analytics: {
        ...stats.rows[0],
        ...commissions.rows[0],
        remainingDailyLimit: (
          BigInt(agent.daily_limit) - BigInt(stats.rows[0]?.today_volume ?? 0)
        ).toString(),
      },
      recentTransactions: recentTxns.rows,
      liquidityLogs: liquidityLogs.rows,
    };
  }

  @Roles(Role.AGENT)
  @Post('cash-in')
  async processCashIn(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { customerPhone: string; amount: string | number; pin: string; note?: string },
  ) {
    const agentRes = await this.db.query<{
      agent_id: string;
      verification_status: string;
      daily_limit: string;
      wallet_id: string;
    }>(
      `SELECT a.agent_id, a.verification_status, a.daily_limit, w.wallet_id
       FROM agents a JOIN wallets w ON w.user_id = a.user_id AND w.currency = 'BDT'
       WHERE a.user_id = $1`,
      [user.userId],
    );
    const agent = agentRes.rows[0];
    if (!agent || agent.verification_status !== 'APPROVED') {
      throw new ForbiddenException('Approved agent profile required to process Cash-In');
    }

    const amountMinor = parseAmountToMinorUnits(body.amount);
    const customerPhone = normalizeBdPhone(body.customerPhone);

    const custRes = await this.db.query<{ wallet_id: string; user_id: string }>(
      `SELECT w.wallet_id, u.user_id FROM users u JOIN wallets w ON w.user_id = u.user_id AND w.currency = 'BDT' WHERE u.phone_number = $1`,
      [customerPhone],
    );
    const customerWallet = custRes.rows[0];
    if (!customerWallet) throw new NotFoundException('Customer wallet not found');
    if (customerWallet.user_id === user.userId) {
      throw new BadRequestException('Agent cannot cash-in to own wallet');
    }

    return this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /cash-in',
      txnType: TransactionType.CASH_IN,
      amountMinor,
      senderWalletId: agent.wallet_id,
      receiverWalletId: customerWallet.wallet_id,
      agentId: agent.agent_id,
      note: body.note || `Cash-In to ${customerPhone}`,
    });
  }

  @Post('cash-out')
  async processCashOut(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { agentCode: string; amount: string | number; pin: string; note?: string },
  ) {
    const agentRes = await this.db.query<{
      agent_id: string;
      user_id: string;
      verification_status: string;
      wallet_id: string;
    }>(
      `SELECT a.agent_id, a.user_id, a.verification_status, w.wallet_id
       FROM agents a JOIN wallets w ON w.user_id = a.user_id AND w.currency = 'BDT'
       WHERE UPPER(a.agent_code) = $1`,
      [body.agentCode.trim().toUpperCase()],
    );
    const agent = agentRes.rows[0];
    if (!agent || agent.verification_status !== 'APPROVED') {
      throw new NotFoundException('Verified agent not found for the provided agent code');
    }
    if (agent.user_id === user.userId) {
      throw new BadRequestException('Cannot cash out to your own agent profile');
    }

    const custWalletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const customerWalletId = custWalletRes.rows[0]?.wallet_id;
    if (!customerWalletId) throw new NotFoundException('Customer BDT wallet not found');

    const amountMinor = parseAmountToMinorUnits(body.amount);

    return this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /cash-out',
      txnType: TransactionType.CASH_OUT,
      amountMinor,
      senderWalletId: customerWalletId,
      receiverWalletId: agent.wallet_id,
      agentId: agent.agent_id,
      note: body.note || `Cash-Out via Agent ${body.agentCode.toUpperCase()}`,
    });
  }
}
