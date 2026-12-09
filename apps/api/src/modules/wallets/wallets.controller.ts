import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';

@ApiTags('wallets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('wallets')
export class WalletsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async listWallets(@CurrentUser() user: AuthUserContext) {
    const walletsRes = await this.db.query<{
      wallet_id: string;
      balance: string;
      currency: string;
      status: string;
      created_at: Date;
    }>(
      'SELECT wallet_id, balance, currency, status, created_at FROM wallets WHERE user_id = $1 ORDER BY created_at ASC',
      [user.userId],
    );

    const walletIds = walletsRes.rows.map((w) => w.wallet_id);
    let summary = {
      totalIncoming: '0',
      totalOutgoing: '0',
      monthlyIncome: '0',
      monthlySpending: '0',
    };

    if (walletIds.length > 0) {
      const agg = await this.db.query<{
        total_in: string;
        total_out: string;
        month_in: string;
        month_out: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN receiver_wallet_id = ANY($1::uuid[]) AND status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS total_in,
           COALESCE(SUM(CASE WHEN sender_wallet_id = ANY($1::uuid[]) AND status = 'SUCCESSFUL' THEN amount + fee ELSE 0 END), 0) AS total_out,
           COALESCE(SUM(CASE WHEN receiver_wallet_id = ANY($1::uuid[]) AND status = 'SUCCESSFUL' AND txn_time >= date_trunc('month', NOW()) THEN amount ELSE 0 END), 0) AS month_in,
           COALESCE(SUM(CASE WHEN sender_wallet_id = ANY($1::uuid[]) AND status = 'SUCCESSFUL' AND txn_time >= date_trunc('month', NOW()) THEN amount + fee ELSE 0 END), 0) AS month_out
         FROM transactions`,
        [walletIds],
      );
      if (agg.rows[0]) {
        summary = {
          totalIncoming: agg.rows[0].total_in,
          totalOutgoing: agg.rows[0].total_out,
          monthlyIncome: agg.rows[0].month_in,
          monthlySpending: agg.rows[0].month_out,
        };
      }
    }

    return {
      wallets: walletsRes.rows,
      summary,
    };
  }

  @Post()
  async createCurrencyWallet(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { currency: string },
  ) {
    const currency = (body.currency || '').toUpperCase().trim();
    if (!['BDT', 'USD', 'EUR', 'GBP'].includes(currency)) {
      throw new BadRequestException('Unsupported currency');
    }

    return this.db.withTransaction(async (client) => {
      const exists = await client.query(
        'SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = $2',
        [user.userId, currency],
      );
      if (exists.rows.length > 0) {
        throw new ConflictException(`User already owns a ${currency} wallet`);
      }

      const wRes = await client.query<{ wallet_id: string }>(
        `INSERT INTO wallets (user_id, balance, currency, status)
         VALUES ($1, 0, $2, 'ACTIVE') RETURNING wallet_id`,
        [user.userId, currency],
      );
      const walletId = wRes.rows[0].wallet_id;

      await client.query(
        `INSERT INTO ledger_accounts (account_code, account_name, account_category, normal_balance, wallet_id, currency, is_system)
         VALUES ($1, $2, 'LIABILITY', 'CREDIT', $3, $4, FALSE)`,
        [`USER_WALLET:${walletId}`, `${user.fullName} (${currency} Wallet)`, walletId, currency],
      );

      return { walletId, currency, balance: '0', status: 'ACTIVE' };
    });
  }

  @Get(':walletId/statement')
  async getStatement(@CurrentUser() user: AuthUserContext, @Param('walletId') walletId: string) {
    const wRes = await this.db.query(
      'SELECT wallet_id, balance, currency, status FROM wallets WHERE wallet_id = $1 AND user_id = $2',
      [walletId, user.userId],
    );
    if (!wRes.rows[0]) {
      throw new BadRequestException('Wallet not found');
    }

    const linesRes = await this.db.query(
      `SELECT jl.journal_line_id, jl.entry_type, jl.amount, jl.currency, jl.created_at,
              je.reference_no, je.description, t.txn_type, t.status, t.transaction_id
       FROM journal_lines jl
       JOIN ledger_accounts la ON la.ledger_account_id = jl.ledger_account_id
       JOIN journal_entries je ON je.journal_entry_id = jl.journal_entry_id
       LEFT JOIN transactions t ON t.transaction_id = je.transaction_id
       WHERE la.wallet_id = $1
       ORDER BY jl.created_at DESC
       LIMIT 100`,
      [walletId],
    );

    return {
      wallet: wRes.rows[0],
      ledgerEntries: linesRes.rows,
    };
  }
}
