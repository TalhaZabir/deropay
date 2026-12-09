import { BadRequestException, Controller, Get, Patch, Post, Query, Body, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { normalizeBdPhone } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly db: DatabaseService) {}

  @Get('me')
  async getProfile(@CurrentUser() user: AuthUserContext) {
    const [uRes, prefRes, notifPrefRes, walletsRes, merchantRes, agentRes, adminRes] = await Promise.all([
      this.db.query(
        `SELECT user_id, full_name, phone_number, email, date_of_birth, registered_at, status, kyc_tier, profile_image_url
         FROM users WHERE user_id = $1`,
        [user.userId],
      ),
      this.db.query('SELECT * FROM user_preferences WHERE user_id = $1', [user.userId]),
      this.db.query('SELECT * FROM notification_preferences WHERE user_id = $1', [user.userId]),
      this.db.query('SELECT wallet_id, balance, currency, status, created_at FROM wallets WHERE user_id = $1', [
        user.userId,
      ]),
      this.db.query(
        'SELECT merchant_id, business_name, category, merchant_code, verification_status, settlement_model FROM merchants WHERE user_id = $1',
        [user.userId],
      ),
      this.db.query(
        'SELECT agent_id, agent_code, location, verification_status, daily_limit FROM agents WHERE user_id = $1',
        [user.userId],
      ),
      this.db.query(
        `SELECT a.admin_id, r.role_name, a.department FROM admin_users a JOIN admin_roles r ON r.role_id = a.role_id WHERE a.user_id = $1`,
        [user.userId],
      ),
    ]);

    return {
      user: uRes.rows[0],
      preferences: prefRes.rows[0] ?? null,
      notificationPreferences: notifPrefRes.rows[0] ?? null,
      wallets: walletsRes.rows,
      merchant: merchantRes.rows[0] ?? null,
      agent: agentRes.rows[0] ?? null,
      admin: adminRes.rows[0] ?? null,
    };
  }

  @Patch('me')
  async updateProfile(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { fullName?: string; email?: string; profileImageUrl?: string },
  ) {
    await this.db.query(
      `UPDATE users
       SET full_name = COALESCE($1, full_name),
           email = COALESCE($2, email),
           profile_image_url = COALESCE($3, profile_image_url),
           updated_at = NOW()
       WHERE user_id = $4`,
      [body.fullName ?? null, body.email ?? null, body.profileImageUrl ?? null, user.userId],
    );
    return { success: true };
  }

  @Patch('me/preferences')
  async updatePreferences(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      language?: 'en' | 'bn';
      theme?: 'light' | 'dark';
      hideBalanceByDefault?: boolean;
      biometricEnabled?: boolean;
    },
  ) {
    await this.db.query(
      `UPDATE user_preferences
       SET language = COALESCE($1, language),
           theme = COALESCE($2, theme),
           hide_balance_by_default = COALESCE($3, hide_balance_by_default),
           biometric_enabled = COALESCE($4, biometric_enabled),
           updated_at = NOW()
       WHERE user_id = $5`,
      [
        body.language ?? null,
        body.theme ?? null,
        body.hideBalanceByDefault ?? null,
        body.biometricEnabled ?? null,
        user.userId,
      ],
    );
    return { success: true };
  }

  @Patch('me/notification-preferences')
  async updateNotificationPreferences(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      pushEnabled?: boolean;
      smsEnabled?: boolean;
      emailEnabled?: boolean;
      txnAlerts?: boolean;
      securityAlerts?: boolean;
      promoAlerts?: boolean;
    },
  ) {
    await this.db.query(
      `UPDATE notification_preferences
       SET push_enabled = COALESCE($1, push_enabled),
           sms_enabled = COALESCE($2, sms_enabled),
           email_enabled = COALESCE($3, email_enabled),
           txn_alerts = COALESCE($4, txn_alerts),
           security_alerts = COALESCE($5, security_alerts),
           promo_alerts = COALESCE($6, promo_alerts),
           updated_at = NOW()
       WHERE user_id = $7`,
      [
        body.pushEnabled ?? null,
        body.smsEnabled ?? null,
        body.emailEnabled ?? null,
        body.txnAlerts ?? null,
        body.securityAlerts ?? null,
        body.promoAlerts ?? null,
        user.userId,
      ],
    );
    return { success: true };
  }

  @Post('me/deactivate')
  async deactivateAccount(@CurrentUser() user: AuthUserContext) {
    await this.db.withTransaction(async (client) => {
      await client.query(`UPDATE users SET status = 'DEACTIVATED', updated_at = NOW() WHERE user_id = $1`, [
        user.userId,
      ]);
      await client.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1`, [user.userId]);
    });
    return { success: true, message: 'Account deactivated' };
  }

  /**
   * Public-safe recipient lookup before Send Money / Request Money.
   * Never exposes private PII such as email, NID, or DOB.
   */
  @Get('lookup')
  async lookupRecipient(@Query('phone') phone?: string, @Query('walletId') walletId?: string) {
    if (!phone && !walletId) {
      throw new BadRequestException('Provide phone or walletId');
    }

    if (phone) {
      const normalized = normalizeBdPhone(phone);
      const res = await this.db.query(
        `SELECT u.user_id, u.full_name, u.phone_number, u.status, u.kyc_tier, u.profile_image_url,
                w.wallet_id, w.currency, w.status AS wallet_status
         FROM users u
         JOIN wallets w ON w.user_id = u.user_id AND w.currency = 'BDT'
         WHERE u.phone_number = $1`,
        [normalized],
      );
      if (!res.rows[0]) throw new BadRequestException('Recipient not found');
      return res.rows[0];
    }

    const res = await this.db.query(
      `SELECT u.user_id, u.full_name, u.phone_number, u.status, u.kyc_tier, u.profile_image_url,
              w.wallet_id, w.currency, w.status AS wallet_status
       FROM wallets w
       JOIN users u ON u.user_id = w.user_id
       WHERE w.wallet_id = $1`,
      [walletId],
    );
    if (!res.rows[0]) throw new BadRequestException('Recipient wallet not found');
    return res.rows[0];
  }
}
