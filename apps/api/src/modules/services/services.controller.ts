import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { normalizeBdPhone, parseAmountToMinorUnits, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { ExternalAdaptersService } from '../adapters/external-adapters.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('recharges & bills')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ServicesController {
  constructor(
    private readonly db: DatabaseService,
    private readonly adapters: ExternalAdaptersService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Get('recharges/operators')
  async listOperators() {
    const [ops, pkgs] = await Promise.all([
      this.db.query('SELECT * FROM mobile_operators WHERE is_active = TRUE ORDER BY name ASC'),
      this.db.query('SELECT * FROM recharge_packages WHERE is_active = TRUE ORDER BY amount ASC'),
    ]);
    return { operators: ops.rows, packages: pkgs.rows };
  }

  @Get('recharges/history')
  async rechargeHistory(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT mr.*, mo.name AS operator_name, mo.code AS operator_code, t.reference_no
       FROM mobile_recharges mr
       JOIN mobile_operators mo ON mo.operator_id = mr.operator_id
       JOIN transactions t ON t.transaction_id = mr.transaction_id
       WHERE mr.user_id = $1 ORDER BY mr.created_at DESC LIMIT 30`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('recharges')
  async executeRecharge(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body()
    body: {
      operatorCode: string;
      targetPhone: string;
      connectionType: 'PREPAID' | 'POSTPAID';
      packageId?: string;
      amount?: string | number;
      pin: string;
    },
  ) {
    const targetPhone = normalizeBdPhone(body.targetPhone);
    const opRes = await this.db.query<{ operator_id: string; code: string; supports_postpaid: boolean }>(
      'SELECT operator_id, code, supports_postpaid FROM mobile_operators WHERE UPPER(code) = $1 AND is_active = TRUE',
      [body.operatorCode.trim().toUpperCase()],
    );
    const op = opRes.rows[0];
    if (!op) throw new NotFoundException('Mobile operator not found');
    if (body.connectionType === 'POSTPAID' && !op.supports_postpaid) {
      throw new BadRequestException('Operator does not support postpaid recharge');
    }

    let amountMinor: bigint;
    if (body.packageId) {
      const pkgRes = await this.db.query<{ amount: string }>(
        'SELECT amount FROM recharge_packages WHERE package_id = $1 AND operator_id = $2 AND is_active = TRUE',
        [body.packageId, op.operator_id],
      );
      if (!pkgRes.rows[0]) throw new NotFoundException('Recharge package not found');
      amountMinor = BigInt(pkgRes.rows[0].amount);
    } else if (body.amount) {
      amountMinor = parseAmountToMinorUnits(body.amount);
    } else {
      throw new BadRequestException('Provide packageId or amount');
    }

    const walletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const walletId = walletRes.rows[0]?.wallet_id;
    if (!walletId) throw new NotFoundException('BDT wallet not found');

    const telcoRes = await this.adapters.executeTelcoRecharge({
      operatorCode: op.code,
      targetPhone,
      amountMinor,
      connectionType: body.connectionType,
    });

    const txn = await this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /recharges',
      txnType: TransactionType.MOBILE_RECHARGE,
      amountMinor,
      senderWalletId: walletId,
      note: `${op.code} ${body.connectionType} recharge for ${targetPhone}`,
      metadata: { providerTxnId: telcoRes.providerTxnId, isSandboxMock: telcoRes.isSandboxMock },
      postCommit: async (client, txnId) => {
        await client.query(
          `INSERT INTO mobile_recharges (transaction_id, user_id, operator_id, package_id, target_phone, connection_type, amount, provider_txn_id, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            txnId,
            user.userId,
            op.operator_id,
            body.packageId ?? null,
            targetPhone,
            body.connectionType,
            amountMinor.toString(),
            telcoRes.providerTxnId,
            telcoRes.status,
          ],
        );
      },
    });

    return { ...txn, providerTxnId: telcoRes.providerTxnId, isSandboxMock: telcoRes.isSandboxMock };
  }

  @Get('bills/billers')
  async listBillers(@Query('category') category?: string) {
    const params: any[] = [];
    let sql = 'SELECT * FROM billers WHERE is_active = TRUE';
    if (category) {
      params.push(category.toUpperCase());
      sql += ' AND category = $1';
    }
    sql += ' ORDER BY category ASC, biller_name ASC';
    const res = await this.db.query(sql, params);
    return { items: res.rows };
  }

  @Get('bills/fetch')
  async fetchBill(
    @Query('billerCode') billerCode: string,
    @Query('consumerAccountNo') consumerAccountNo: string,
  ) {
    if (!billerCode || !consumerAccountNo) {
      throw new BadRequestException('Provide billerCode and consumerAccountNo');
    }
    const biller = await this.db.query('SELECT * FROM billers WHERE UPPER(biller_code) = $1', [
      billerCode.trim().toUpperCase(),
    ]);
    if (!biller.rows[0]) throw new NotFoundException('Biller not found');
    const fetched = await this.adapters.fetchUtilityBill(billerCode.toUpperCase(), consumerAccountNo.trim());
    return { biller: biller.rows[0], ...fetched };
  }

  @Get('bills/saved')
  async listSavedBills(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT sb.*, b.biller_code, b.biller_name, b.category
       FROM saved_bill_accounts sb JOIN billers b ON b.biller_id = sb.biller_id
       WHERE sb.user_id = $1 ORDER BY sb.created_at DESC`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('bills/saved')
  async saveBillAccount(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { billerId: string; consumerAccountNo: string; nickname?: string },
  ) {
    const res = await this.db.query(
      `INSERT INTO saved_bill_accounts (user_id, biller_id, consumer_account_no, nickname)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, biller_id, consumer_account_no) DO UPDATE SET nickname = $4
       RETURNING *`,
      [user.userId, body.billerId, body.consumerAccountNo.trim(), body.nickname ?? null],
    );
    return res.rows[0];
  }

  @Delete('bills/saved/:id')
  async deleteSavedBill(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query('DELETE FROM saved_bill_accounts WHERE saved_bill_id = $1 AND user_id = $2', [
      id,
      user.userId,
    ]);
    return { success: true };
  }

  @Get('bills/recurring')
  async listRecurring(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT rp.*, b.biller_name, b.biller_code
       FROM recurring_payments rp LEFT JOIN billers b ON b.biller_id = rp.biller_id
       WHERE rp.user_id = $1 ORDER BY rp.created_at DESC`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('bills/recurring')
  async createRecurring(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      billerId: string;
      consumerAccountNo: string;
      amount: string | number;
      frequency: 'WEEKLY' | 'MONTHLY';
    },
  ) {
    const amountMinor = parseAmountToMinorUnits(body.amount);
    const days = body.frequency === 'WEEKLY' ? 7 : 30;
    const nextRun = new Date(Date.now() + days * 86400000);
    const res = await this.db.query(
      `INSERT INTO recurring_payments (user_id, biller_id, consumer_account_no, amount, frequency, next_run_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [user.userId, body.billerId, body.consumerAccountNo.trim(), amountMinor.toString(), body.frequency, nextRun],
    );
    return res.rows[0];
  }

  @Get('bills/history')
  async billHistory(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT bp.*, b.biller_name, b.biller_code, b.category, t.reference_no
       FROM bill_payments bp
       JOIN billers b ON b.biller_id = bp.biller_id
       JOIN transactions t ON t.transaction_id = bp.transaction_id
       WHERE bp.user_id = $1 ORDER BY bp.created_at DESC LIMIT 30`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('bills/pay')
  async payBill(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body()
    body: {
      billerCode: string;
      consumerAccountNo: string;
      billingPeriod?: string;
      amount: string | number;
      pin: string;
    },
  ) {
    const billerRes = await this.db.query<{
      biller_id: string;
      biller_code: string;
      biller_name: string;
      fee_fixed: string;
      fee_bps: number;
    }>('SELECT * FROM billers WHERE UPPER(biller_code) = $1 AND is_active = TRUE', [
      body.billerCode.trim().toUpperCase(),
    ]);
    const biller = billerRes.rows[0];
    if (!biller) throw new NotFoundException('Biller not found');

    const amountMinor = parseAmountToMinorUnits(body.amount);
    const walletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const walletId = walletRes.rows[0]?.wallet_id;
    if (!walletId) throw new NotFoundException('BDT wallet not found');

    const billerPayRes = await this.adapters.payUtilityBill(biller.biller_code, body.consumerAccountNo);

    const txn = await this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /bills/pay',
      txnType: TransactionType.BILL_PAYMENT,
      amountMinor,
      senderWalletId: walletId,
      note: `${biller.biller_name} (${body.consumerAccountNo})`,
      metadata: {
        providerReceiptNo: billerPayRes.providerReceiptNo,
        isSandboxMock: billerPayRes.isSandboxMock,
      },
      postCommit: async (client, txnId) => {
        await client.query(
          `INSERT INTO bill_payments (transaction_id, biller_id, user_id, consumer_account_no, billing_period, bill_amount, provider_receipt_no, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            txnId,
            biller.biller_id,
            user.userId,
            body.consumerAccountNo.trim(),
            body.billingPeriod ?? null,
            amountMinor.toString(),
            billerPayRes.providerReceiptNo,
            billerPayRes.status,
          ],
        );
      },
    });

    return {
      ...txn,
      providerReceiptNo: billerPayRes.providerReceiptNo,
      isSandboxMock: billerPayRes.isSandboxMock,
    };
  }
}
