import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { normalizeBdPhone } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';

@ApiTags('beneficiaries')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('beneficiaries')
export class BeneficiariesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT b.*, u.full_name AS target_user_name
       FROM saved_beneficiaries b
       LEFT JOIN wallets w ON w.wallet_id = b.target_wallet_id
       LEFT JOIN users u ON u.user_id = w.user_id
       WHERE b.user_id = $1 ORDER BY b.created_at DESC`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post()
  async create(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      beneficiaryType: 'WALLET' | 'BANK_ACCOUNT' | 'MERCHANT';
      nickname: string;
      targetPhone?: string;
      targetWalletId?: string;
      targetBankAccountId?: string;
    },
  ) {
    const phone = body.targetPhone ? normalizeBdPhone(body.targetPhone) : null;
    let walletId = body.targetWalletId ?? null;
    if (phone && !walletId) {
      const w = await this.db.query<{ wallet_id: string }>(
        `SELECT w.wallet_id FROM users u JOIN wallets w ON w.user_id = u.user_id AND w.currency = 'BDT' WHERE u.phone_number = $1`,
        [phone],
      );
      walletId = w.rows[0]?.wallet_id ?? null;
    }

    const res = await this.db.query(
      `INSERT INTO saved_beneficiaries (user_id, beneficiary_type, nickname, target_phone, target_wallet_id, target_bank_account_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        user.userId,
        body.beneficiaryType,
        body.nickname.trim(),
        phone,
        walletId,
        body.targetBankAccountId ?? null,
      ],
    );
    return res.rows[0];
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query('DELETE FROM saved_beneficiaries WHERE beneficiary_id = $1 AND user_id = $2', [
      id,
      user.userId,
    ]);
    return { success: true };
  }
}
