import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Role, TransactionType } from '@deropay/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUserContext, CurrentUser, RequirePermissions, Roles } from '../../common/auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.FINANCE_ADMIN, Role.COMPLIANCE_OFFICER, Role.SUPPORT_AGENT)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly engine: TransactionEngineService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('overview')
  async overview() {
    const [users, wallets, txns, revenue, merchants, agents, pendingKyc, fraudAlerts] = await Promise.all([
      this.db.query(
        `SELECT COUNT(*) AS total_users, COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active_users FROM users`,
      ),
      this.db.query(`SELECT COUNT(*) AS total_wallets, COALESCE(SUM(balance), 0) AS total_float FROM wallets`),
      this.db.query(
        `SELECT COUNT(*) AS total_txns,
                COUNT(*) FILTER (WHERE status = 'SUCCESSFUL') AS successful_txns,
                COUNT(*) FILTER (WHERE status = 'FAILED') AS failed_txns,
                COALESCE(SUM(CASE WHEN status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS total_volume
         FROM transactions`,
      ),
      this.db.query(
        `SELECT COALESCE(SUM(CASE WHEN jl.entry_type = 'CREDIT' THEN jl.amount ELSE -jl.amount END), 0) AS platform_revenue
         FROM journal_lines jl
         JOIN ledger_accounts la ON la.ledger_account_id = jl.ledger_account_id
         WHERE la.account_code = 'SYS:FEE_REVENUE'`,
      ),
      this.db.query(
        `SELECT COUNT(*) AS total_merchants, COUNT(*) FILTER (WHERE verification_status = 'APPROVED') AS approved_merchants FROM merchants`,
      ),
      this.db.query(
        `SELECT COUNT(*) AS total_agents, COUNT(*) FILTER (WHERE verification_status = 'APPROVED') AS approved_agents FROM agents`,
      ),
      this.db.query(
        `SELECT COUNT(*) AS pending_kyc FROM kyc_applications WHERE status IN ('SUBMITTED', 'UNDER_REVIEW')`,
      ),
      this.db.query(`SELECT COUNT(*) AS open_alerts FROM fraud_alerts WHERE status = 'OPEN'`),
    ]);

    return {
      users: users.rows[0],
      wallets: wallets.rows[0],
      transactions: txns.rows[0],
      platformRevenue: revenue.rows[0]?.platform_revenue ?? '0',
      merchants: merchants.rows[0],
      agents: agents.rows[0],
      pendingKyc: Number(pendingKyc.rows[0]?.pending_kyc ?? 0),
      openFraudAlerts: Number(fraudAlerts.rows[0]?.open_alerts ?? 0),
    };
  }

  @RequirePermissions('users.read')
  @Get('users')
  async listUsers(@Query('q') q?: string) {
    const params: any[] = [];
    let where = '';
    if (q) {
      params.push(`%${q.trim()}%`);
      where = `WHERE u.full_name ILIKE $1 OR u.phone_number ILIKE $1 OR u.email ILIKE $1`;
    }
    const res = await this.db.query(
      `SELECT u.user_id, u.full_name, u.phone_number, u.email, u.status, u.kyc_tier, u.registered_at,
              w.wallet_id, w.balance, w.currency, w.status AS wallet_status
       FROM users u
       LEFT JOIN wallets w ON w.user_id = u.user_id AND w.currency = 'BDT'
       ${where}
       ORDER BY u.registered_at DESC LIMIT 100`,
      params,
    );
    return { items: res.rows };
  }

  @RequirePermissions('users.manage')
  @Post('users/:userId/status')
  async updateUserStatus(
    @CurrentUser() admin: AuthUserContext,
    @Param('userId') userId: string,
    @Body() body: { status: 'ACTIVE' | 'SUSPENDED' | 'LOCKED'; reason: string },
    @Req() req: Request,
  ) {
    const prev = await this.db.query('SELECT status FROM users WHERE user_id = $1', [userId]);
    if (!prev.rows[0]) throw new NotFoundException('User not found');

    await this.db.withTransaction(async (client) => {
      await client.query('UPDATE users SET status = $1, updated_at = NOW() WHERE user_id = $2', [
        body.status,
        userId,
      ]);
      if (body.status !== 'ACTIVE') {
        await client.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [userId]);
      }
      await this.audit.record(
        {
          actorUserId: admin.userId,
          actorAdminId: admin.adminId,
          actorRole: admin.adminRole || 'ADMIN',
          action: 'USER_STATUS_UPDATED',
          entityType: 'users',
          entityId: userId,
          beforeState: prev.rows[0],
          afterState: { status: body.status, reason: body.reason },
          ipAddress: req.ip,
        },
        client,
      );
    });

    return { success: true, userId, status: body.status };
  }

  @RequirePermissions('users.manage')
  @Post('wallets/:walletId/status')
  async updateWalletStatus(
    @CurrentUser() admin: AuthUserContext,
    @Param('walletId') walletId: string,
    @Body() body: { status: 'ACTIVE' | 'FROZEN' | 'CLOSED'; reason: string },
    @Req() req: Request,
  ) {
    const prev = await this.db.query('SELECT wallet_id, user_id, status FROM wallets WHERE wallet_id = $1', [
      walletId,
    ]);
    if (!prev.rows[0]) throw new NotFoundException('Wallet not found');

    await this.db.withTransaction(async (client) => {
      await client.query('UPDATE wallets SET status = $1, updated_at = NOW() WHERE wallet_id = $2', [
        body.status,
        walletId,
      ]);
      await this.audit.record(
        {
          actorUserId: admin.userId,
          actorAdminId: admin.adminId,
          actorRole: admin.adminRole || 'ADMIN',
          action: 'WALLET_STATUS_UPDATED',
          entityType: 'wallets',
          entityId: walletId,
          beforeState: prev.rows[0],
          afterState: { status: body.status, reason: body.reason },
          ipAddress: req.ip,
        },
        client,
      );
    });

    await this.notifications.send({
      userId: prev.rows[0].user_id,
      eventType: 'SECURITY_ALERT',
      title: `Wallet ${body.status}`,
      body: `Your wallet status has been updated to ${body.status}. Reason: ${body.reason}`,
      referenceId: walletId,
    });

    return { success: true, walletId, status: body.status };
  }

  @RequirePermissions('kyc.review')
  @Get('kyc')
  async listKycApplications(@Query('status') status?: string) {
    const params: any[] = [];
    const filter = status ? (params.push(status), 'WHERE k.status = $1') : '';
    const res = await this.db.query(
      `SELECT k.*, u.phone_number, u.full_name, u.kyc_tier
       FROM kyc_applications k JOIN users u ON u.user_id = k.user_id
       ${filter}
       ORDER BY k.submitted_at DESC LIMIT 50`,
      params,
    );
    return { items: res.rows };
  }

  @RequirePermissions('kyc.review')
  @Post('kyc/:kycId/review')
  async reviewKyc(
    @CurrentUser() admin: AuthUserContext,
    @Param('kycId') kycId: string,
    @Body() body: { decision: 'APPROVED' | 'REJECTED'; kycTier?: 'STANDARD' | 'ENHANCED'; notes?: string },
    @Req() req: Request,
  ) {
    const kycRes = await this.db.query('SELECT * FROM kyc_applications WHERE kyc_id = $1', [kycId]);
    const kyc = kycRes.rows[0];
    if (!kyc) throw new NotFoundException('KYC application not found');

    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE kyc_applications
         SET status = $1, reviewed_by = $2, rejection_reason = $3, reviewed_at = NOW()
         WHERE kyc_id = $4`,
        [body.decision, admin.adminId ?? null, body.decision === 'REJECTED' ? body.notes ?? 'Rejected' : null, kycId],
      );
      await client.query(
        `INSERT INTO kyc_verification_history (kyc_id, previous_status, new_status, actor_admin_id, notes)
         VALUES ($1, $2, $3, $4, $5)`,
        [kycId, kyc.status, body.decision, admin.adminId ?? null, body.notes ?? null],
      );
      if (body.decision === 'APPROVED') {
        await client.query(
          `UPDATE users SET kyc_tier = $1, nid_number = $2, status = 'ACTIVE', updated_at = NOW() WHERE user_id = $3`,
          [body.kycTier ?? 'STANDARD', kyc.nid_number, kyc.user_id],
        );
      }
      await this.audit.record(
        {
          actorUserId: admin.userId,
          actorAdminId: admin.adminId,
          actorRole: admin.adminRole || 'ADMIN',
          action: `KYC_${body.decision}`,
          entityType: 'kyc_applications',
          entityId: kycId,
          beforeState: { status: kyc.status },
          afterState: body,
          ipAddress: req.ip,
        },
        client,
      );
    });

    await this.notifications.send({
      userId: kyc.user_id,
      eventType: 'KYC_REVIEWED',
      title: `KYC ${body.decision}`,
      body:
        body.decision === 'APPROVED'
          ? `Your KYC verification is approved! Account upgraded to ${body.kycTier ?? 'STANDARD'} tier.`
          : `Your KYC application was rejected: ${body.notes || 'Please re-submit clear documents.'}`,
      referenceId: kycId,
    });

    return { success: true, kycId, decision: body.decision };
  }

  @RequirePermissions('merchants.manage')
  @Get('merchants')
  async listMerchants() {
    const res = await this.db.query(
      `SELECT m.*, u.full_name, u.phone_number, w.balance AS wallet_balance
       FROM merchants m
       JOIN users u ON u.user_id = m.user_id
       LEFT JOIN wallets w ON w.user_id = m.user_id AND w.currency = 'BDT'
       ORDER BY m.created_at DESC`,
    );
    return { items: res.rows };
  }

  @RequirePermissions('merchants.manage')
  @Post('merchants/:merchantId/status')
  async updateMerchantStatus(
    @CurrentUser() admin: AuthUserContext,
    @Param('merchantId') merchantId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED' | 'SUSPENDED' },
    @Req() req: Request,
  ) {
    const prev = await this.db.query('SELECT * FROM merchants WHERE merchant_id = $1', [merchantId]);
    if (!prev.rows[0]) throw new NotFoundException('Merchant not found');

    await this.db.withTransaction(async (client) => {
      await client.query(
        'UPDATE merchants SET verification_status = $1, updated_at = NOW() WHERE merchant_id = $2',
        [body.status, merchantId],
      );
      await this.audit.record(
        {
          actorUserId: admin.userId,
          actorAdminId: admin.adminId,
          actorRole: admin.adminRole || 'ADMIN',
          action: 'MERCHANT_STATUS_UPDATED',
          entityType: 'merchants',
          entityId: merchantId,
          beforeState: { verification_status: prev.rows[0].verification_status },
          afterState: { verification_status: body.status },
          ipAddress: req.ip,
        },
        client,
      );
    });
    return { success: true, merchantId, status: body.status };
  }

  @RequirePermissions('merchants.manage')
  @Get('settlements')
  async listSettlements() {
    const res = await this.db.query(
      `SELECT ms.*, m.business_name, m.merchant_code, ba.account_number, b.bank_name
       FROM merchant_settlements ms
       JOIN merchants m ON m.merchant_id = ms.merchant_id
       JOIN bank_accounts ba ON ba.account_id = ms.bank_account_id
       JOIN banks b ON b.bank_id = ba.bank_id
       ORDER BY ms.requested_at DESC`,
    );
    return { items: res.rows };
  }

  @RequirePermissions('merchants.manage')
  @Post('settlements/:settlementId/settle')
  async settleMerchantPayout(
    @CurrentUser() admin: AuthUserContext,
    @Param('settlementId') settlementId: string,
    @Req() req: Request,
  ) {
    const sRes = await this.db.query<{
      settlement_id: string;
      merchant_id: string;
      net_amount: string;
      status: string;
      wallet_id: string;
    }>(
      `SELECT ms.*, w.wallet_id
       FROM merchant_settlements ms
       JOIN merchants m ON m.merchant_id = ms.merchant_id
       JOIN wallets w ON w.user_id = m.user_id AND w.currency = 'BDT'
       WHERE ms.settlement_id = $1`,
      [settlementId],
    );
    const st = sRes.rows[0];
    if (!st) throw new NotFoundException('Settlement not found');
    if (st.status !== 'PENDING' && st.status !== 'APPROVED') {
      throw new BadRequestException(`Settlement already in status ${st.status}`);
    }

    const txn = await this.engine.execute({
      actorUserId: admin.userId,
      skipPinCheck: true,
      idempotencyKey: `settlement-${settlementId}`,
      endpoint: `POST /admin/settlements/${settlementId}/settle`,
      txnType: TransactionType.SETTLEMENT,
      amountMinor: BigInt(st.net_amount),
      overrideFeeMinor: 0n,
      senderWalletId: st.wallet_id,
      merchantId: st.merchant_id,
      note: `Merchant Settlement ${settlementId}`,
      postCommit: async (client, txnId) => {
        await client.query(
          `UPDATE merchant_settlements SET status = 'SETTLED', transaction_id = $1, settled_at = NOW() WHERE settlement_id = $2`,
          [txnId, settlementId],
        );
        await this.audit.record(
          {
            actorUserId: admin.userId,
            actorAdminId: admin.adminId,
            actorRole: admin.adminRole || 'ADMIN',
            action: 'MERCHANT_SETTLEMENT_PROCESSED',
            entityType: 'merchant_settlements',
            entityId: settlementId,
            afterState: { transactionId: txnId, netAmount: st.net_amount },
            ipAddress: req.ip,
          },
          client,
        );
      },
    });

    return txn;
  }

  @RequirePermissions('agents.manage')
  @Get('agents')
  async listAgents() {
    const res = await this.db.query(
      `SELECT a.*, u.full_name, u.phone_number, w.balance AS wallet_balance
       FROM agents a
       JOIN users u ON u.user_id = a.user_id
       LEFT JOIN wallets w ON w.user_id = a.user_id AND w.currency = 'BDT'
       ORDER BY a.created_at DESC`,
    );
    return { items: res.rows };
  }

  @RequirePermissions('agents.manage')
  @Post('agents/:agentId/status')
  async updateAgentStatus(
    @CurrentUser() admin: AuthUserContext,
    @Param('agentId') agentId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED' | 'SUSPENDED'; commissionRateBps?: number },
    @Req() req: Request,
  ) {
    const prev = await this.db.query('SELECT * FROM agents WHERE agent_id = $1', [agentId]);
    if (!prev.rows[0]) throw new NotFoundException('Agent not found');

    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE agents
         SET verification_status = $1,
             commission_rate_bps = COALESCE($2, commission_rate_bps),
             updated_at = NOW()
         WHERE agent_id = $3`,
        [body.status, body.commissionRateBps ?? null, agentId],
      );
      await this.audit.record(
        {
          actorUserId: admin.userId,
          actorAdminId: admin.adminId,
          actorRole: admin.adminRole || 'ADMIN',
          action: 'AGENT_STATUS_UPDATED',
          entityType: 'agents',
          entityId: agentId,
          beforeState: { verification_status: prev.rows[0].verification_status },
          afterState: body,
          ipAddress: req.ip,
        },
        client,
      );
    });
    return { success: true, agentId, status: body.status };
  }

  @RequirePermissions('transactions.refund')
  @Post('transactions/:transactionId/reverse')
  async reverseTransaction(
    @CurrentUser() admin: AuthUserContext,
    @Param('transactionId') transactionId: string,
    @Body() body: { reason: string },
    @Req() req: Request,
  ) {
    const result = await this.engine.executeRefundOrReversal({
      originalTransactionId: transactionId,
      actorUserId: admin.userId,
      mode: 'REVERSAL',
      reason: body.reason || 'Admin Reversal',
    });
    await this.audit.record({
      actorUserId: admin.userId,
      actorAdminId: admin.adminId,
      actorRole: admin.adminRole || 'ADMIN',
      action: 'TRANSACTION_REVERSED',
      entityType: 'transactions',
      entityId: transactionId,
      afterState: result,
      ipAddress: req.ip,
    });
    return result;
  }

  @RequirePermissions('finance.configure')
  @Get('fees')
  async listFees() {
    const res = await this.db.query('SELECT * FROM fee_structures ORDER BY txn_type ASC');
    return { items: res.rows };
  }

  @RequirePermissions('finance.configure')
  @Post('fees')
  async upsertFee(
    @CurrentUser() admin: AuthUserContext,
    @Body()
    body: {
      feeId?: string;
      txnType: string;
      fixedFeeMinor: string;
      percentageBps: number;
      minFeeMinor?: string;
      maxFeeMinor?: string;
    },
    @Req() req: Request,
  ) {
    let row;
    if (body.feeId) {
      const res = await this.db.query(
        `UPDATE fee_structures SET fixed_fee = $1, percentage_bps = $2, min_fee = COALESCE($3, min_fee), max_fee = COALESCE($4, max_fee)
         WHERE fee_id = $5 RETURNING *`,
        [body.fixedFeeMinor, body.percentageBps, body.minFeeMinor ?? null, body.maxFeeMinor ?? null, body.feeId],
      );
      row = res.rows[0];
    } else {
      const res = await this.db.query(
        `INSERT INTO fee_structures (txn_type, fixed_fee, percentage_bps, min_fee, max_fee)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [body.txnType, body.fixedFeeMinor, body.percentageBps, body.minFeeMinor ?? '0', body.maxFeeMinor ?? '100000'],
      );
      row = res.rows[0];
    }
    await this.audit.record({
      actorUserId: admin.userId,
      actorAdminId: admin.adminId,
      actorRole: admin.adminRole || 'ADMIN',
      action: 'FEE_STRUCTURE_UPDATED',
      entityType: 'fee_structures',
      entityId: row?.fee_id,
      afterState: body,
      ipAddress: req.ip,
    });
    return row;
  }

  @RequirePermissions('finance.configure')
  @Get('limits')
  async listLimits() {
    const res = await this.db.query('SELECT * FROM transaction_limits ORDER BY kyc_tier ASC, txn_type ASC');
    return { items: res.rows };
  }

  @RequirePermissions('finance.configure')
  @Post('reconcile')
  async runReconciliation(@CurrentUser() admin: AuthUserContext, @Req() req: Request) {
    const run = await this.ledger.reconcileAllWallets(admin.adminId);
    await this.audit.record({
      actorUserId: admin.userId,
      actorAdminId: admin.adminId,
      actorRole: admin.adminRole || 'ADMIN',
      action: 'LEDGER_RECONCILIATION_RUN',
      entityType: 'reconciliation_runs',
      entityId: run.run_id,
      afterState: { status: run.status, mismatchedWallets: run.mismatched_wallets },
      ipAddress: req.ip,
    });
    return run;
  }

  @RequirePermissions('finance.configure')
  @Get('reconciliations')
  async listReconciliations() {
    const res = await this.db.query('SELECT * FROM reconciliation_runs ORDER BY run_date DESC LIMIT 20');
    return { items: res.rows };
  }

  @RequirePermissions('fraud.manage')
  @Get('fraud-alerts')
  async listFraudAlerts() {
    const res = await this.db.query(
      `SELECT fa.*, u.full_name, u.phone_number, t.reference_no, t.amount
       FROM fraud_alerts fa
       JOIN users u ON u.user_id = fa.user_id
       LEFT JOIN transactions t ON t.transaction_id = fa.transaction_id
       ORDER BY fa.created_at DESC LIMIT 50`,
    );
    return { items: res.rows };
  }

  @RequirePermissions('fraud.manage')
  @Post('fraud-alerts/:alertId/status')
  async updateFraudAlert(
    @CurrentUser() admin: AuthUserContext,
    @Param('alertId') alertId: string,
    @Body() body: { status: 'ACKNOWLEDGED' | 'ESCALATED' | 'DISMISSED' },
  ) {
    const res = await this.db.query(
      'UPDATE fraud_alerts SET status = $1, reviewed_by = $2 WHERE alert_id = $3 RETURNING *',
      [body.status, admin.adminId ?? null, alertId],
    );
    return res.rows[0];
  }

  @RequirePermissions('fraud.manage')
  @Get('risk-rules')
  async listRiskRules() {
    const res = await this.db.query('SELECT * FROM risk_rules ORDER BY rule_code ASC');
    return { items: res.rows };
  }

  @RequirePermissions('fraud.manage')
  @Patch('risk-rules/:ruleCode')
  async updateRiskRule(
    @Param('ruleCode') ruleCode: string,
    @Body() body: { isEnabled?: boolean; thresholdValue?: string; action?: 'ALERT' | 'BLOCK' | 'STEP_UP_OTP' },
  ) {
    const res = await this.db.query(
      `UPDATE risk_rules
       SET is_enabled = COALESCE($1, is_enabled),
           threshold_value = COALESCE($2, threshold_value),
           action = COALESCE($3, action),
           updated_at = NOW()
       WHERE rule_code = $4 RETURNING *`,
      [body.isEnabled ?? null, body.thresholdValue ?? null, body.action ?? null, ruleCode],
    );
    return res.rows[0];
  }

  @Get('audit-logs')
  async listAuditLogs() {
    const res = await this.db.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
    return { items: res.rows };
  }

  @RequirePermissions('system.manage')
  @Get('settings')
  async listSettings() {
    const res = await this.db.query('SELECT * FROM system_settings ORDER BY setting_key ASC');
    return { items: res.rows };
  }

  @RequirePermissions('system.manage')
  @Patch('settings/:key')
  async updateSetting(
    @CurrentUser() admin: AuthUserContext,
    @Param('key') key: string,
    @Body() body: { settingValue: Record<string, any> },
    @Req() req: Request,
  ) {
    const res = await this.db.query(
      `UPDATE system_settings SET setting_value = $1, updated_by = $2, updated_at = NOW()
       WHERE setting_key = $3 RETURNING *`,
      [JSON.stringify(body.settingValue), admin.adminId ?? null, key],
    );
    await this.audit.record({
      actorUserId: admin.userId,
      actorAdminId: admin.adminId,
      actorRole: admin.adminRole || 'ADMIN',
      action: 'SYSTEM_SETTING_UPDATED',
      entityType: 'system_settings',
      afterState: { key, settingValue: body.settingValue },
      ipAddress: req.ip,
    });
    return res.rows[0];
  }
}
