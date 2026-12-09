import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { normalizeBdPhone, parseAmountToMinorUnits, Role, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/jwt-auth.guard';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('merchants, qr & payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class MerchantsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Get('merchants')
  async listMerchants(@Query('q') q?: string) {
    const params: any[] = [];
    let filter = `WHERE m.verification_status = 'APPROVED'`;
    if (q) {
      params.push(`%${q.trim()}%`);
      filter += ` AND (m.business_name ILIKE $1 OR m.merchant_code ILIKE $1 OR m.category ILIKE $1)`;
    }
    const res = await this.db.query(
      `SELECT m.merchant_id, m.business_name, m.category, m.merchant_code, m.settlement_model, u.phone_number
       FROM merchants m JOIN users u ON u.user_id = m.user_id ${filter} ORDER BY m.business_name ASC LIMIT 50`,
      params,
    );
    return { items: res.rows };
  }

  @Post('merchants/register')
  async registerMerchant(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { businessName: string; category: string; settlementModel?: 'INSTANT' | 'T_PLUS_1' | 'WEEKLY' },
  ) {
    const existing = await this.db.query('SELECT merchant_id FROM merchants WHERE user_id = $1', [
      user.userId,
    ]);
    if (existing.rows[0]) {
      throw new ConflictException('User already has a merchant profile');
    }

    const code = `MRC-${Math.floor(100000 + Math.random() * 900000)}`;
    const res = await this.db.query(
      `INSERT INTO merchants (user_id, business_name, category, merchant_code, verification_status, settlement_model)
       VALUES ($1, $2, $3, $4, 'PENDING', $5) RETURNING *`,
      [
        user.userId,
        body.businessName.trim(),
        body.category.trim(),
        code,
        body.settlementModel || 'T_PLUS_1',
      ],
    );
    return res.rows[0];
  }

  @Roles(Role.MERCHANT)
  @Get('merchants/dashboard')
  async merchantDashboard(@CurrentUser() user: AuthUserContext) {
    const mRes = await this.db.query(
      `SELECT m.*, w.wallet_id, w.balance AS wallet_balance, w.currency
       FROM merchants m
       JOIN wallets w ON w.user_id = m.user_id AND w.currency = 'BDT'
       WHERE m.user_id = $1`,
      [user.userId],
    );
    const merchant = mRes.rows[0];
    if (!merchant) throw new NotFoundException('Merchant profile not found');

    const [analytics, recentTxns, settlements, staff, qrCodes] = await Promise.all([
      this.db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'SUCCESSFUL' THEN amount ELSE 0 END), 0) AS total_sales,
           COALESCE(SUM(CASE WHEN status = 'SUCCESSFUL' AND txn_time >= date_trunc('day', NOW()) THEN amount ELSE 0 END), 0) AS daily_revenue,
           COALESCE(SUM(CASE WHEN status = 'SUCCESSFUL' AND txn_time >= date_trunc('month', NOW()) THEN amount ELSE 0 END), 0) AS monthly_sales,
           COALESCE(AVG(CASE WHEN status = 'SUCCESSFUL' THEN amount END), 0) AS avg_txn_value,
           COUNT(CASE WHEN status = 'SUCCESSFUL' THEN 1 END) AS total_txns,
           COUNT(CASE WHEN status = 'REFUNDED' THEN 1 END) AS refunded_count
         FROM transactions WHERE merchant_id = $1 AND txn_type = 'MERCHANT_PAYMENT'`,
        [merchant.merchant_id],
      ),
      this.db.query(
        `SELECT t.transaction_id, t.reference_no, t.amount, t.fee, t.status, t.note, t.txn_time,
                su.full_name AS customer_name, su.phone_number AS customer_phone
         FROM transactions t
         LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
         LEFT JOIN users su ON su.user_id = sw.user_id
         WHERE t.merchant_id = $1
         ORDER BY t.txn_time DESC LIMIT 30`,
        [merchant.merchant_id],
      ),
      this.db.query(
        `SELECT ms.*, ba.account_number, b.bank_name
         FROM merchant_settlements ms
         JOIN bank_accounts ba ON ba.account_id = ms.bank_account_id
         JOIN banks b ON b.bank_id = ba.bank_id
         WHERE ms.merchant_id = $1 ORDER BY ms.requested_at DESC LIMIT 20`,
        [merchant.merchant_id],
      ),
      this.db.query(
        `SELECT s.*, u.full_name, u.phone_number
         FROM merchant_staff s JOIN users u ON u.user_id = s.user_id
         WHERE s.merchant_id = $1 ORDER BY s.created_at DESC`,
        [merchant.merchant_id],
      ),
      this.db.query(
        `SELECT qr_id, qr_type, amount, currency, is_used, expires_at, created_at
         FROM merchant_qr_codes WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [merchant.merchant_id],
      ),
    ]);

    return {
      merchant,
      analytics: analytics.rows[0],
      recentTransactions: recentTxns.rows,
      settlements: settlements.rows,
      staff: staff.rows,
      qrCodes: qrCodes.rows,
    };
  }

  @Roles(Role.MERCHANT)
  @Patch('merchants/profile')
  async updateMerchantProfile(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { businessName?: string; category?: string; settlementModel?: 'INSTANT' | 'T_PLUS_1' | 'WEEKLY' },
  ) {
    const res = await this.db.query(
      `UPDATE merchants
       SET business_name = COALESCE($1, business_name),
           category = COALESCE($2, category),
           settlement_model = COALESCE($3, settlement_model),
           updated_at = NOW()
       WHERE user_id = $4 RETURNING *`,
      [body.businessName ?? null, body.category ?? null, body.settlementModel ?? null, user.userId],
    );
    return res.rows[0];
  }

  @Roles(Role.MERCHANT)
  @Post('merchants/staff')
  async addStaff(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { phoneNumber: string; staffRole: 'MANAGER' | 'CASHIER' | 'VIEWER' },
  ) {
    const mRes = await this.db.query<{ merchant_id: string }>(
      'SELECT merchant_id FROM merchants WHERE user_id = $1',
      [user.userId],
    );
    const merchantId = mRes.rows[0]?.merchant_id;
    if (!merchantId) throw new NotFoundException('Merchant not found');

    const phone = normalizeBdPhone(body.phoneNumber);
    const uRes = await this.db.query<{ user_id: string }>('SELECT user_id FROM users WHERE phone_number = $1', [
      phone,
    ]);
    if (!uRes.rows[0]) throw new NotFoundException('Staff user account not found');

    const res = await this.db.query(
      `INSERT INTO merchant_staff (merchant_id, user_id, staff_role)
       VALUES ($1, $2, $3)
       ON CONFLICT (merchant_id, user_id) DO UPDATE SET staff_role = $3, is_active = TRUE
       RETURNING *`,
      [merchantId, uRes.rows[0].user_id, body.staffRole],
    );
    return res.rows[0];
  }

  @Roles(Role.MERCHANT)
  @Delete('merchants/staff/:staffId')
  async removeStaff(@CurrentUser() user: AuthUserContext, @Param('staffId') staffId: string) {
    await this.db.query(
      `DELETE FROM merchant_staff s USING merchants m
       WHERE s.staff_id = $1 AND s.merchant_id = m.merchant_id AND m.user_id = $2`,
      [staffId, user.userId],
    );
    return { success: true };
  }

  @Roles(Role.MERCHANT)
  @Post('merchants/settlements')
  async requestSettlement(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { bankAccountId: string; amount: string | number },
  ) {
    const mRes = await this.db.query<{
      merchant_id: string;
      wallet_id: string;
      balance: string;
      settlement_model: string;
    }>(
      `SELECT m.merchant_id, m.settlement_model, w.wallet_id, w.balance
       FROM merchants m JOIN wallets w ON w.user_id = m.user_id AND w.currency = 'BDT'
       WHERE m.user_id = $1`,
      [user.userId],
    );
    const merchant = mRes.rows[0];
    if (!merchant) throw new NotFoundException('Merchant not found');

    const amountMinor = parseAmountToMinorUnits(body.amount);
    if (BigInt(merchant.balance) < amountMinor) {
      throw new BadRequestException('Insufficient merchant wallet balance for settlement');
    }

    const bankAcc = await this.db.query(
      'SELECT account_id FROM bank_accounts WHERE account_id = $1 AND user_id = $2',
      [body.bankAccountId, user.userId],
    );
    if (!bankAcc.rows[0]) throw new NotFoundException('Linked bank account not found');

    const res = await this.db.query(
      `INSERT INTO merchant_settlements (merchant_id, bank_account_id, gross_amount, platform_fee, net_amount, status)
       VALUES ($1, $2, $3, 0, $3, 'PENDING') RETURNING *`,
      [merchant.merchant_id, body.bankAccountId, amountMinor.toString()],
    );
    return res.rows[0];
  }

  /**
   * Generate tamper-proof HMAC-signed QR token. Never leaks wallet_id.
   */
  @Post('qr/generate')
  async generateQr(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      qrType: 'MERCHANT_STATIC' | 'MERCHANT_DYNAMIC' | 'PERSONAL_RECEIVE' | 'PAYMENT_REQUEST';
      amount?: string | number;
      expiresInMinutes?: number;
    },
  ) {
    let merchantId: string | null = null;
    let merchantCode: string | null = null;
    let displayName = user.fullName;

    if (body.qrType === 'MERCHANT_STATIC' || body.qrType === 'MERCHANT_DYNAMIC') {
      const mRes = await this.db.query<{
        merchant_id: string;
        merchant_code: string;
        business_name: string;
        verification_status: string;
      }>('SELECT merchant_id, merchant_code, business_name, verification_status FROM merchants WHERE user_id = $1', [
        user.userId,
      ]);
      const m = mRes.rows[0];
      if (!m || m.verification_status !== 'APPROVED') {
        throw new ForbiddenException('Approved merchant profile required to generate merchant QR');
      }
      merchantId = m.merchant_id;
      merchantCode = m.merchant_code;
      displayName = m.business_name;
    }

    const amountMinor = body.amount ? parseAmountToMinorUnits(body.amount) : null;
    if ((body.qrType === 'MERCHANT_DYNAMIC' || body.qrType === 'PAYMENT_REQUEST') && !amountMinor) {
      throw new BadRequestException('Dynamic and Payment Request QR codes require an amount');
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const expMinutes = body.expiresInMinutes ?? (body.qrType === 'MERCHANT_STATIC' ? 525600 : 15);
    const expiresAt = new Date(Date.now() + expMinutes * 60 * 1000);
    const qrId = crypto.randomUUID();

    const canonical = JSON.stringify({
      qrId,
      qrType: body.qrType,
      merchantCode,
      userMask: merchantCode ? null : user.phoneNumber.slice(-4),
      amount: amountMinor ? amountMinor.toString() : null,
      currency: 'BDT',
      nonce,
      exp: expiresAt.toISOString(),
    });
    const sig = this.crypto.signQrPayload(canonical);
    const signedToken = Buffer.from(JSON.stringify({ payload: canonical, sig }), 'utf8').toString('base64url');
    const payloadHash = this.crypto.sha256(signedToken);

    await this.db.query(
      `INSERT INTO merchant_qr_codes (qr_id, merchant_id, user_id, qr_type, token_payload_hash, amount, currency, nonce, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'BDT', $7, $8)`,
      [
        qrId,
        merchantId,
        user.userId,
        body.qrType,
        payloadHash,
        amountMinor ? amountMinor.toString() : null,
        nonce,
        expiresAt,
      ],
    );

    return {
      qrId,
      qrType: body.qrType,
      displayName,
      merchantCode,
      amount: amountMinor ? amountMinor.toString() : null,
      expiresAt,
      qrToken: signedToken,
    };
  }

  @Post('qr/validate')
  async validateQr(@Body() body: { qrToken: string }) {
    let parsed: { payload: string; sig: string };
    let data: {
      qrId: string;
      qrType: string;
      merchantCode: string | null;
      amount: string | null;
      currency: string;
      nonce: string;
      exp: string;
    };

    try {
      const raw = Buffer.from(body.qrToken, 'base64url').toString('utf8');
      parsed = JSON.parse(raw);
      if (!this.crypto.verifyQrSignature(parsed.payload, parsed.sig)) {
        throw new Error('Signature mismatch');
      }
      data = JSON.parse(parsed.payload);
    } catch {
      throw new BadRequestException('Invalid or tampered QR code');
    }

    const qrRes = await this.db.query<{
      qr_id: string;
      qr_type: string;
      merchant_id: string | null;
      user_id: string | null;
      amount: string | null;
      is_used: boolean;
      expires_at: Date | null;
      business_name: string | null;
      merchant_code: string | null;
      category: string | null;
      recipient_name: string | null;
      recipient_phone: string | null;
    }>(
      `SELECT q.*, m.business_name, m.merchant_code, m.category, u.full_name AS recipient_name, u.phone_number AS recipient_phone
       FROM merchant_qr_codes q
       LEFT JOIN merchants m ON m.merchant_id = q.merchant_id
       LEFT JOIN users u ON u.user_id = q.user_id
       WHERE q.qr_id = $1 AND q.nonce = $2`,
      [data.qrId, data.nonce],
    );
    const qr = qrRes.rows[0];
    if (!qr) throw new NotFoundException('QR record not found');
    if (qr.expires_at && new Date(qr.expires_at) <= new Date()) {
      throw new BadRequestException('QR code has expired');
    }
    if ((qr.qr_type === 'MERCHANT_DYNAMIC' || qr.qr_type === 'PAYMENT_REQUEST') && qr.is_used) {
      throw new BadRequestException('This single-use QR code has already been redeemed');
    }

    return {
      valid: true,
      qrId: qr.qr_id,
      qrType: qr.qr_type,
      merchantCode: qr.merchant_code,
      merchantName: qr.business_name,
      category: qr.category,
      recipientName: qr.recipient_name,
      recipientPhone: qr.recipient_phone,
      amount: qr.amount,
      currency: 'BDT',
    };
  }

  @Post('payments/merchant')
  async payMerchant(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body()
    body: {
      merchantCode?: string;
      qrToken?: string;
      amount?: string | number;
      pin: string;
      note?: string;
    },
  ) {
    let resolvedMerchantCode = body.merchantCode?.trim().toUpperCase();
    let resolvedAmountMinor: bigint | null = body.amount ? parseAmountToMinorUnits(body.amount) : null;
    let qrIdToConsume: string | null = null;

    if (body.qrToken) {
      const qrInfo = await this.validateQr({ qrToken: body.qrToken });
      if (!qrInfo.merchantCode) {
        throw new BadRequestException('QR code is not a merchant QR. Use Send Money for personal QR.');
      }
      resolvedMerchantCode = qrInfo.merchantCode;
      if (qrInfo.amount) {
        resolvedAmountMinor = BigInt(qrInfo.amount);
      }
      if (qrInfo.qrType === 'MERCHANT_DYNAMIC') {
        qrIdToConsume = qrInfo.qrId;
      }
    }

    if (!resolvedMerchantCode) {
      throw new BadRequestException('Provide merchantCode or merchant qrToken');
    }
    if (!resolvedAmountMinor) {
      throw new BadRequestException('Payment amount is required');
    }

    const mRes = await this.db.query<{
      merchant_id: string;
      user_id: string;
      business_name: string;
      verification_status: string;
      wallet_id: string;
    }>(
      `SELECT m.merchant_id, m.user_id, m.business_name, m.verification_status, w.wallet_id
       FROM merchants m JOIN wallets w ON w.user_id = m.user_id AND w.currency = 'BDT'
       WHERE UPPER(m.merchant_code) = $1`,
      [resolvedMerchantCode],
    );
    const merchant = mRes.rows[0];
    if (!merchant || merchant.verification_status !== 'APPROVED') {
      throw new NotFoundException('Verified merchant not found');
    }

    const senderWRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const senderWalletId = senderWRes.rows[0]?.wallet_id;
    if (!senderWalletId) throw new NotFoundException('Customer BDT wallet not found');

    return this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /payments/merchant',
      txnType: TransactionType.MERCHANT_PAYMENT,
      amountMinor: resolvedAmountMinor,
      senderWalletId,
      receiverWalletId: merchant.wallet_id,
      merchantId: merchant.merchant_id,
      note: body.note || `Payment to ${merchant.business_name}`,
      postCommit: async (client) => {
        if (qrIdToConsume) {
          const upd = await client.query(
            `UPDATE merchant_qr_codes SET is_used = TRUE WHERE qr_id = $1 AND is_used = FALSE RETURNING qr_id`,
            [qrIdToConsume],
          );
          if (!upd.rows[0]) {
            throw new BadRequestException('Dynamic QR code was already used');
          }
        }
      },
    });
  }
}
