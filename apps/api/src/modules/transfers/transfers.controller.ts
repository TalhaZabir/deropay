import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { normalizeBdPhone, parseAmountToMinorUnits, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('transfers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('transfers')
export class TransfersController {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: TransactionEngineService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post('send-money')
  async sendMoney(
    @CurrentUser() user: AuthUserContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body()
    body: {
      recipientPhone?: string;
      recipientWalletId?: string;
      amount: string | number;
      pin: string;
      note?: string;
    },
  ) {
    if (!body.recipientPhone && !body.recipientWalletId) {
      throw new BadRequestException('Provide recipientPhone or recipientWalletId');
    }

    const amountMinor = parseAmountToMinorUnits(body.amount);

    const senderWalletRes = await this.db.query<{ wallet_id: string }>(
      `SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`,
      [user.userId],
    );
    const senderWalletId = senderWalletRes.rows[0]?.wallet_id;
    if (!senderWalletId) throw new NotFoundException('Sender BDT wallet not found');

    let receiverWalletId = body.recipientWalletId ?? null;
    if (body.recipientPhone) {
      const phone = normalizeBdPhone(body.recipientPhone);
      const recvRes = await this.db.query<{ wallet_id: string }>(
        `SELECT w.wallet_id FROM users u JOIN wallets w ON w.user_id = u.user_id AND w.currency = 'BDT' WHERE u.phone_number = $1`,
        [phone],
      );
      receiverWalletId = recvRes.rows[0]?.wallet_id ?? null;
    }

    if (!receiverWalletId) {
      throw new NotFoundException('Recipient wallet not found');
    }

    return this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey,
      endpoint: 'POST /transfers/send-money',
      txnType: TransactionType.SEND_MONEY,
      amountMinor,
      senderWalletId,
      receiverWalletId,
      note: body.note,
    });
  }

  @Post('requests')
  async createRequest(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { payerPhone: string; amount: string | number; note?: string },
  ) {
    const payerPhone = normalizeBdPhone(body.payerPhone);
    const amountMinor = parseAmountToMinorUnits(body.amount);

    const payerRes = await this.db.query<{ user_id: string; full_name: string }>(
      'SELECT user_id, full_name FROM users WHERE phone_number = $1',
      [payerPhone],
    );
    const payer = payerRes.rows[0];
    if (!payer) throw new NotFoundException('Payer not found');
    if (payer.user_id === user.userId) {
      throw new BadRequestException('Cannot request money from yourself');
    }

    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const ins = await this.db.query(
      `INSERT INTO payment_requests (requester_user_id, payer_user_id, amount, currency, note, expires_at)
       VALUES ($1, $2, $3, 'BDT', $4, $5) RETURNING *`,
      [user.userId, payer.user_id, amountMinor.toString(), body.note ?? null, expiresAt],
    );

    await this.notifications.send({
      userId: payer.user_id,
      eventType: 'PAYMENT_REQUEST_RECEIVED',
      title: 'Money Request Received',
      body: `${user.fullName} requested ৳${(Number(amountMinor) / 100).toFixed(2)} from you.`,
      referenceId: ins.rows[0].request_id,
    });

    return ins.rows[0];
  }

  @Get('requests')
  async listRequests(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT pr.*, ru.full_name AS requester_name, ru.phone_number AS requester_phone,
              pu.full_name AS payer_name, pu.phone_number AS payer_phone
       FROM payment_requests pr
       JOIN users ru ON ru.user_id = pr.requester_user_id
       JOIN users pu ON pu.user_id = pr.payer_user_id
       WHERE pr.requester_user_id = $1 OR pr.payer_user_id = $1
       ORDER BY pr.created_at DESC`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('requests/:requestId/accept')
  async acceptRequest(
    @CurrentUser() user: AuthUserContext,
    @Param('requestId') requestId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { pin: string },
  ) {
    const reqRes = await this.db.query<{
      request_id: string;
      requester_user_id: string;
      payer_user_id: string;
      amount: string;
      status: string;
      expires_at: Date;
      note: string | null;
    }>('SELECT * FROM payment_requests WHERE request_id = $1', [requestId]);

    const pr = reqRes.rows[0];
    if (!pr || pr.payer_user_id !== user.userId) {
      throw new NotFoundException('Payment request not found');
    }
    if (pr.status !== 'PENDING') {
      throw new BadRequestException(`Request is already ${pr.status}`);
    }
    if (new Date(pr.expires_at) <= new Date()) {
      await this.db.query(`UPDATE payment_requests SET status = 'EXPIRED' WHERE request_id = $1`, [requestId]);
      throw new BadRequestException('Payment request has expired');
    }

    const [senderW, receiverW] = await Promise.all([
      this.db.query<{ wallet_id: string }>(`SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`, [
        pr.payer_user_id,
      ]),
      this.db.query<{ wallet_id: string }>(`SELECT wallet_id FROM wallets WHERE user_id = $1 AND currency = 'BDT'`, [
        pr.requester_user_id,
      ]),
    ]);

    return this.engine.execute({
      actorUserId: user.userId,
      pin: body.pin,
      idempotencyKey: idempotencyKey || `payreq-${requestId}`,
      endpoint: `POST /transfers/requests/${requestId}/accept`,
      txnType: TransactionType.REQUEST_PAYMENT,
      amountMinor: BigInt(pr.amount),
      senderWalletId: senderW.rows[0].wallet_id,
      receiverWalletId: receiverW.rows[0].wallet_id,
      note: pr.note ?? 'Payment Request Fulfilled',
      postCommit: async (client, txnId) => {
        await client.query(
          `UPDATE payment_requests SET status = 'ACCEPTED', transaction_id = $1, responded_at = NOW() WHERE request_id = $2`,
          [txnId, requestId],
        );
      },
    });
  }

  @Post('requests/:requestId/reject')
  async rejectRequest(@CurrentUser() user: AuthUserContext, @Param('requestId') requestId: string) {
    const res = await this.db.query(
      `UPDATE payment_requests SET status = 'REJECTED', responded_at = NOW()
       WHERE request_id = $1 AND payer_user_id = $2 AND status = 'PENDING' RETURNING *`,
      [requestId, user.userId],
    );
    if (!res.rows[0]) throw new NotFoundException('Pending payment request not found');
    return res.rows[0];
  }
}

@ApiTags('statements')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('statements')
export class StatementsController {
  constructor(private readonly db: DatabaseService) {}

  @Get('export.csv')
  async exportCsv(
    @CurrentUser() user: AuthUserContext,
    @Query('fromDate') fromDate: string | undefined,
    @Query('toDate') toDate: string | undefined,
    @Res() res: Response,
  ) {
    const params: any[] = [user.userId];
    const extra: string[] = [];
    if (fromDate) {
      params.push(fromDate);
      extra.push(`t.txn_time >= $${params.length}::timestamptz`);
    }
    if (toDate) {
      params.push(toDate);
      extra.push(`t.txn_time <= $${params.length}::timestamptz`);
    }
    const extraSql = extra.length ? `AND ${extra.join(' AND ')}` : '';

    const rows = await this.db.query(
      `SELECT t.reference_no, t.txn_type, t.status, t.amount, t.fee, t.currency, t.txn_time, t.note
       FROM transactions t
       LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
       LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
       WHERE (sw.user_id = $1 OR rw.user_id = $1) ${extraSql}
       ORDER BY t.txn_time DESC LIMIT 1000`,
      params,
    );

    const header = 'reference_no,txn_type,status,amount_bdt,fee_bdt,currency,txn_time,note\n';
    const csvRows = rows.rows
      .map((r) => {
        const amt = (Number(r.amount) / 100).toFixed(2);
        const fee = (Number(r.fee) / 100).toFixed(2);
        const note = String(r.note || '').replace(/"/g, '""');
        return `${r.reference_no},${r.txn_type},${r.status},${amt},${fee},${r.currency},${new Date(r.txn_time).toISOString()},"${note}"`;
      })
      .join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="DeroPay-Statement.csv"');
    res.send(header + csvRows);
  }
}
