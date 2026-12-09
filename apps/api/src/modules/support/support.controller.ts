import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@deropay/shared';
import { AuthUserContext, CurrentUser, Public, Roles } from '../../common/auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../../common/auth/jwt-auth.guard';
import { DatabaseService } from '../../database/database.service';
import { TransactionEngineService } from '../transactions/transaction-engine.service';

@ApiTags('refunds, disputes & support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class SupportController {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: TransactionEngineService,
  ) {}

  @Public()
  @Get('support/faqs')
  async getFaqs() {
    const res = await this.db.query(
      'SELECT * FROM faq_articles WHERE is_published = TRUE ORDER BY sort_order ASC',
    );
    return { items: res.rows };
  }

  @Post('refunds')
  async requestRefund(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { transactionId: string; reason: string },
  ) {
    const txnRes = await this.db.query<{
      transaction_id: string;
      amount: string;
      status: string;
      sender_user_id: string | null;
      receiver_user_id: string | null;
    }>(
      `SELECT t.transaction_id, t.amount, t.status, sw.user_id AS sender_user_id, rw.user_id AS receiver_user_id
       FROM transactions t
       LEFT JOIN wallets sw ON sw.wallet_id = t.sender_wallet_id
       LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
       WHERE t.transaction_id = $1`,
      [body.transactionId],
    );
    const txn = txnRes.rows[0];
    if (!txn || (txn.sender_user_id !== user.userId && txn.receiver_user_id !== user.userId)) {
      throw new NotFoundException('Transaction not found');
    }
    if (txn.status !== 'SUCCESSFUL') {
      throw new BadRequestException('Only successful transactions are eligible for refund');
    }

    const res = await this.db.query(
      `INSERT INTO refunds (original_transaction_id, requested_by_user_id, amount, reason, status)
       VALUES ($1, $2, $3, $4, 'REQUESTED') RETURNING *`,
      [txn.transaction_id, user.userId, txn.amount, body.reason.trim()],
    );
    return res.rows[0];
  }

  @Get('refunds')
  async listRefunds(@CurrentUser() user: AuthUserContext) {
    const isAdmin =
      user.roles.includes(Role.SUPER_ADMIN) || user.roles.includes(Role.FINANCE_ADMIN);
    if (isAdmin) {
      const res = await this.db.query(
        `SELECT r.*, t.reference_no, t.txn_type FROM refunds r JOIN transactions t ON t.transaction_id = r.original_transaction_id ORDER BY r.created_at DESC LIMIT 50`,
      );
      return { items: res.rows };
    }
    const res = await this.db.query(
      `SELECT r.*, t.reference_no, t.txn_type
       FROM refunds r
       JOIN transactions t ON t.transaction_id = r.original_transaction_id
       LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
       WHERE r.requested_by_user_id = $1 OR rw.user_id = $1
       ORDER BY r.created_at DESC LIMIT 50`,
      [user.userId],
    );
    return { items: res.rows };
  }

  @Post('refunds/:refundId/approve')
  async approveRefund(@CurrentUser() user: AuthUserContext, @Param('refundId') refundId: string) {
    const refRes = await this.db.query<{
      refund_id: string;
      original_transaction_id: string;
      status: string;
      reason: string;
      merchant_user_id: string | null;
    }>(
      `SELECT r.*, rw.user_id AS merchant_user_id
       FROM refunds r
       JOIN transactions t ON t.transaction_id = r.original_transaction_id
       LEFT JOIN wallets rw ON rw.wallet_id = t.receiver_wallet_id
       WHERE r.refund_id = $1`,
      [refundId],
    );
    const ref = refRes.rows[0];
    if (!ref) throw new NotFoundException('Refund request not found');
    if (ref.status !== 'REQUESTED') throw new BadRequestException(`Refund is already ${ref.status}`);

    const isFinanceAdmin =
      user.roles.includes(Role.SUPER_ADMIN) || user.roles.includes(Role.FINANCE_ADMIN);
    const isMerchantOwner = user.roles.includes(Role.MERCHANT) && ref.merchant_user_id === user.userId;

    if (!isFinanceAdmin && !isMerchantOwner) {
      throw new ForbiddenException('Only merchant owner or finance administrator can approve this refund');
    }

    const executed = await this.engine.executeRefundOrReversal({
      originalTransactionId: ref.original_transaction_id,
      actorUserId: user.userId,
      mode: 'REFUND',
      reason: ref.reason,
    });

    await this.db.query(
      `UPDATE refunds SET status = 'COMPLETED', refund_transaction_id = $1, approved_by_admin_id = $2, processed_at = NOW()
       WHERE refund_id = $3`,
      [executed.refundTransactionId, user.adminId ?? null, refundId],
    );

    return executed;
  }

  @Post('disputes')
  async openDispute(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { transactionId: string; reasonCode: string; description: string },
  ) {
    const res = await this.db.query(
      `INSERT INTO disputes (transaction_id, opened_by_user_id, reason_code, description)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.transactionId, user.userId, body.reasonCode.trim(), body.description.trim()],
    );
    return res.rows[0];
  }

  @Get('disputes')
  async listDisputes(@CurrentUser() user: AuthUserContext) {
    const isSupportOrAdmin =
      user.roles.includes(Role.SUPER_ADMIN) ||
      user.roles.includes(Role.SUPPORT_AGENT) ||
      user.roles.includes(Role.FINANCE_ADMIN);

    const res = isSupportOrAdmin
      ? await this.db.query(
          `SELECT d.*, t.reference_no, u.full_name AS opener_name, u.phone_number AS opener_phone
           FROM disputes d JOIN transactions t ON t.transaction_id = d.transaction_id JOIN users u ON u.user_id = d.opened_by_user_id
           ORDER BY d.created_at DESC LIMIT 50`,
        )
      : await this.db.query(
          `SELECT d.*, t.reference_no FROM disputes d JOIN transactions t ON t.transaction_id = d.transaction_id
           WHERE d.opened_by_user_id = $1 ORDER BY d.created_at DESC`,
          [user.userId],
        );
    return { items: res.rows };
  }

  @Post('support/tickets')
  async createTicket(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { category: string; subject: string; message: string; transactionId?: string; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' },
  ) {
    const ticketNo = `TKT-${Date.now().toString(36).toUpperCase()}`;
    return this.db.withTransaction(async (client) => {
      const tRes = await client.query<{ ticket_id: string }>(
        `INSERT INTO support_tickets (ticket_no, user_id, transaction_id, category, subject, priority)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [ticketNo, user.userId, body.transactionId ?? null, body.category, body.subject.trim(), body.priority ?? 'MEDIUM'],
      );
      const ticket = tRes.rows[0];
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_id, message_body)
         VALUES ($1, 'USER', $2, $3)`,
        [ticket.ticket_id, user.userId, body.message.trim()],
      );
      return ticket;
    });
  }

  @Get('support/tickets')
  async listTickets(@CurrentUser() user: AuthUserContext) {
    const isSupport =
      user.roles.includes(Role.SUPER_ADMIN) || user.roles.includes(Role.SUPPORT_AGENT);
    const res = isSupport
      ? await this.db.query(
          `SELECT st.*, u.full_name, u.phone_number FROM support_tickets st JOIN users u ON u.user_id = st.user_id ORDER BY st.updated_at DESC LIMIT 50`,
        )
      : await this.db.query(
          'SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY updated_at DESC',
          [user.userId],
        );
    return { items: res.rows };
  }

  @Get('support/tickets/:ticketId')
  async getTicketThread(@CurrentUser() user: AuthUserContext, @Param('ticketId') ticketId: string) {
    const tRes = await this.db.query('SELECT * FROM support_tickets WHERE ticket_id = $1', [ticketId]);
    const ticket = tRes.rows[0];
    if (!ticket) throw new NotFoundException('Ticket not found');

    const isSupport =
      user.roles.includes(Role.SUPER_ADMIN) || user.roles.includes(Role.SUPPORT_AGENT);
    if (!isSupport && ticket.user_id !== user.userId) {
      throw new ForbiddenException('Access denied');
    }

    const msgs = await this.db.query(
      'SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY created_at ASC',
      [ticketId],
    );
    return { ticket, messages: msgs.rows };
  }

  @Post('support/tickets/:ticketId/reply')
  async replyTicket(
    @CurrentUser() user: AuthUserContext,
    @Param('ticketId') ticketId: string,
    @Body() body: { message: string; status?: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED' },
  ) {
    const tRes = await this.db.query('SELECT * FROM support_tickets WHERE ticket_id = $1', [ticketId]);
    const ticket = tRes.rows[0];
    if (!ticket) throw new NotFoundException('Ticket not found');

    const isSupport =
      user.roles.includes(Role.SUPER_ADMIN) || user.roles.includes(Role.SUPPORT_AGENT);
    if (!isSupport && ticket.user_id !== user.userId) {
      throw new ForbiddenException('Access denied');
    }

    await this.db.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_id, message_body)
         VALUES ($1, $2, $3, $4)`,
        [ticketId, isSupport ? 'SUPPORT_AGENT' : 'USER', user.userId, body.message.trim()],
      );
      await client.query(
        `UPDATE support_tickets SET status = COALESCE($1, status), assigned_admin_id = COALESCE($2, assigned_admin_id), updated_at = NOW()
         WHERE ticket_id = $3`,
        [body.status ?? (isSupport ? 'WAITING_USER' : 'IN_PROGRESS'), user.adminId ?? null, ticketId],
      );
    });
    return { success: true };
  }

  @Roles(Role.SUPPORT_AGENT, Role.FINANCE_ADMIN, Role.SUPER_ADMIN)
  @Post('disputes/:disputeId/resolve')
  async resolveDispute(
    @CurrentUser() user: AuthUserContext,
    @Param('disputeId') disputeId: string,
    @Body() body: { status: 'INVESTIGATING' | 'RESOLVED_REFUND' | 'RESOLVED_REJECTED' | 'CLOSED'; resolutionNotes: string },
  ) {
    const res = await this.db.query(
      `UPDATE disputes
       SET status = $1, resolution_notes = $2, assigned_admin_id = $3,
           resolved_at = CASE WHEN $1 IN ('RESOLVED_REFUND','RESOLVED_REJECTED','CLOSED') THEN NOW() ELSE NULL END
       WHERE dispute_id = $4 RETURNING *`,
      [body.status, body.resolutionNotes, user.adminId ?? null, disputeId],
    );
    return res.rows[0];
  }
}
