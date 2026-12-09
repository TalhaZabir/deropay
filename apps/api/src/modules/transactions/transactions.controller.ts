import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import PDFDocument from 'pdfkit';
import { formatMinorUnits, Role, TransactionType } from '@deropay/shared';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { TransactionEngineService } from './transaction-engine.service';

@ApiTags('transactions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Get('fee-preview')
  async previewFee(
    @Query('txnType') txnType: TransactionType,
    @Query('amountMinor') amountMinor: string,
    @Query('merchantId') merchantId?: string,
  ) {
    if (!txnType || !amountMinor || !/^\d+$/.test(amountMinor)) {
      throw new BadRequestException('Provide valid txnType and integer amountMinor');
    }
    const amt = BigInt(amountMinor);
    const fee = await this.engine.previewFee(txnType, amt, merchantId);
    return {
      txnType,
      amountMinor: amt.toString(),
      feeMinor: fee.toString(),
      totalDebitMinor:
        txnType === TransactionType.MERCHANT_PAYMENT ? amt.toString() : (amt + fee).toString(),
    };
  }

  @Get()
  async list(
    @CurrentUser() user: AuthUserContext,
    @Query('txnType') txnType?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('limit') limit = '30',
    @Query('offset') offset = '0',
  ) {
    const isAdmin =
      user.roles.includes(Role.SUPER_ADMIN) ||
      user.roles.includes(Role.FINANCE_ADMIN) ||
      user.roles.includes(Role.COMPLIANCE_OFFICER) ||
      user.roles.includes(Role.SUPPORT_AGENT);

    const conditions: string[] = [];
    const params: any[] = [];

    if (!isAdmin) {
      params.push(user.userId);
      conditions.push(
        `(sw.user_id = $${params.length} OR rw.user_id = $${params.length})`,
      );
    }
    if (txnType) {
      params.push(txnType);
      conditions.push(`t.txn_type = $${params.length}`);
    }
    if (status) {
      params.push(status);
      conditions.push(`t.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      conditions.push(
        `(t.reference_no ILIKE $${params.length} OR su.phone_number ILIKE $${params.length} OR ru.phone_number ILIKE $${params.length} OR su.full_name ILIKE $${params.length} OR ru.full_name ILIKE $${params.length})`,
      );
    }
    if (fromDate) {
      params.push(fromDate);
      conditions.push(`t.txn_time >= $${params.length}::timestamptz`);
    }
    if (toDate) {
      params.push(toDate);
      conditions.push(`t.txn_time <= $${params.length}::timestamptz`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const lim = Math.min(Number(limit) || 30, 100);
    const off = Number(offset) || 0;

    const sql = `
      SELECT t.transaction_id, t.reference_no, t.txn_type, t.status, t.amount, t.fee, t.currency, t.note, t.txn_time,
             t.sender_wallet_id, t.receiver_wallet_id, t.merchant_id, t.agent_id,
             su.full_name AS sender_name, su.phone_number AS sender_phone,
             ru.full_name AS receiver_name, ru.phone_number AS receiver_phone,
             m.business_name AS merchant_name, a.agent_code
      FROM transactions t
      LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
      LEFT JOIN users su ON su.user_id = sw.user_id
      LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
      LEFT JOIN users ru ON ru.user_id = rw.user_id
      LEFT JOIN merchants m ON m.merchant_id = t.merchant_id
      LEFT JOIN agents a ON a.agent_id = t.agent_id
      ${whereClause}
      ORDER BY t.txn_time DESC
      LIMIT ${lim} OFFSET ${off}
    `;

    const res = await this.db.query(sql, params);
    return { items: res.rows, limit: lim, offset: off };
  }

  @Get(':id')
  async getDetail(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const res = await this.db.query(
      `SELECT t.*, su.user_id AS sender_user_id, su.full_name AS sender_name, su.phone_number AS sender_phone,
              ru.user_id AS receiver_user_id, ru.full_name AS receiver_name, ru.phone_number AS receiver_phone,
              m.business_name AS merchant_name, a.agent_code
       FROM transactions t
       LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
       LEFT JOIN users su ON su.user_id = sw.user_id
       LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
       LEFT JOIN users ru ON ru.user_id = rw.user_id
       LEFT JOIN merchants m ON m.merchant_id = t.merchant_id
       LEFT JOIN agents a ON a.agent_id = t.agent_id
       WHERE t.transaction_id = $1`,
      [id],
    );
    const txn = res.rows[0];
    if (!txn) throw new NotFoundException('Transaction not found');

    const isAdmin =
      user.roles.includes(Role.SUPER_ADMIN) ||
      user.roles.includes(Role.FINANCE_ADMIN) ||
      user.roles.includes(Role.COMPLIANCE_OFFICER) ||
      user.roles.includes(Role.SUPPORT_AGENT);

    if (!isAdmin && txn.sender_user_id !== user.userId && txn.receiver_user_id !== user.userId) {
      throw new NotFoundException('Transaction not found');
    }

    const [history, ledgerLines] = await Promise.all([
      this.db.query(
        'SELECT * FROM transaction_status_history WHERE transaction_id = $1 ORDER BY changed_at ASC',
        [id],
      ),
      this.db.query(
        `SELECT jl.journal_line_id, jl.entry_type, jl.amount, jl.currency, la.account_code, la.account_name
         FROM journal_entries je
         JOIN journal_lines jl ON jl.journal_entry_id = je.journal_entry_id
         JOIN ledger_accounts la ON la.ledger_account_id = jl.ledger_account_id
         WHERE je.transaction_id = $1`,
        [id],
      ),
    ]);

    return {
      transaction: txn,
      statusHistory: history.rows,
      ledgerEntries: ledgerLines.rows,
    };
  }

  @Get(':id/receipt.pdf')
  async downloadReceiptPdf(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const detail = await this.getDetail(user, id);
    const t = detail.transaction;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="DeroPay-Receipt-${t.reference_no}.pdf"`);

    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    doc.pipe(res);

    doc.rect(0, 0, doc.page.width, 72).fill('#E2136E');
    doc.fillColor('#FFFFFF').fontSize(20).text('DeroPay', 36, 22);
    doc.fontSize(10).text('Digital Transaction Receipt', 36, 46);

    doc.fillColor('#18181B').moveDown(2);
    doc.fontSize(12).text(`Reference No: ${t.reference_no}`, 36, 95);
    doc.fontSize(10).fillColor('#6B7280').text(`Date: ${new Date(t.txn_time).toISOString()}`);
    doc.moveDown();

    doc.fillColor('#18181B').fontSize(11);
    doc.text(`Type: ${t.txn_type}`);
    doc.text(`Status: ${t.status}`);
    doc.text(`Amount: ${formatMinorUnits(t.amount, t.currency)}`);
    doc.text(`Fee: ${formatMinorUnits(t.fee, t.currency)}`);
    if (t.sender_name) doc.text(`Sender: ${t.sender_name} (${t.sender_phone})`);
    if (t.receiver_name) doc.text(`Recipient: ${t.receiver_name} (${t.receiver_phone})`);
    if (t.merchant_name) doc.text(`Merchant: ${t.merchant_name}`);
    if (t.agent_code) doc.text(`Agent Code: ${t.agent_code}`);
    if (t.note) doc.text(`Note: ${t.note}`);

    doc.moveDown(2);
    doc.fontSize(8).fillColor('#6B7280').text('Generated by DeroPay Double-Entry Ledger Engine');
    doc.end();
  }
}
