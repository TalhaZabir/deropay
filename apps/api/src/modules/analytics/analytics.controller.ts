import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@deropay/shared';
import { AuthUserContext, CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';

@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly db: DatabaseService) {}

  @Get('customer')
  async customerAnalytics(@CurrentUser() user: AuthUserContext) {
    const wRes = await this.db.query<{ wallet_id: string }>(
      'SELECT wallet_id FROM wallets WHERE user_id = $1',
      [user.userId],
    );
    const walletIds = wRes.rows.map((w) => w.wallet_id);
    if (!walletIds.length) {
      return { spendingByCategory: [], dailyTrends: [] };
    }

    const [categories, dailyTrends] = await Promise.all([
      this.db.query(
        `SELECT txn_type AS category, COALESCE(SUM(amount + fee), 0) AS total_amount, COUNT(*) AS count
         FROM transactions
         WHERE sender_wallet_id = ANY($1::uuid[]) AND status = 'SUCCESSFUL'
           AND txn_time >= NOW() - INTERVAL '30 days'
         GROUP BY txn_type
         ORDER BY total_amount DESC`,
        [walletIds],
      ),
      this.db.query(
        `SELECT to_char(date_trunc('day', txn_time), 'YYYY-MM-DD') AS day,
                COALESCE(SUM(CASE WHEN receiver_wallet_id = ANY($1::uuid[]) THEN amount ELSE 0 END), 0) AS incoming,
                COALESCE(SUM(CASE WHEN sender_wallet_id = ANY($1::uuid[]) THEN amount + fee ELSE 0 END), 0) AS outgoing
         FROM transactions
         WHERE (sender_wallet_id = ANY($1::uuid[]) OR receiver_wallet_id = ANY($1::uuid[]))
           AND status = 'SUCCESSFUL' AND txn_time >= NOW() - INTERVAL '14 days'
         GROUP BY date_trunc('day', txn_time)
         ORDER BY day ASC`,
        [walletIds],
      ),
    ]);

    return {
      spendingByCategory: categories.rows,
      dailyTrends: dailyTrends.rows,
    };
  }

  @Roles(Role.SUPER_ADMIN, Role.FINANCE_ADMIN)
  @Get('platform')
  async platformAnalytics() {
    const [byType, dailyVolume] = await Promise.all([
      this.db.query(
        `SELECT txn_type, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS volume, COALESCE(SUM(fee), 0) AS fees
         FROM transactions WHERE status = 'SUCCESSFUL'
         GROUP BY txn_type ORDER BY volume DESC`,
      ),
      this.db.query(
        `SELECT to_char(date_trunc('day', txn_time), 'YYYY-MM-DD') AS day,
                COUNT(*) AS count,
                COALESCE(SUM(amount), 0) AS volume
         FROM transactions
         WHERE status = 'SUCCESSFUL' AND txn_time >= NOW() - INTERVAL '14 days'
         GROUP BY date_trunc('day', txn_time)
         ORDER BY day ASC`,
      ),
    ]);
    return {
      byTransactionType: byType.rows,
      dailyVolume: dailyVolume.rows,
    };
  }
}
