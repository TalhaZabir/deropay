import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import {
  calculateBpsFee,
  formatMinorUnits,
  LedgerEntryType,
  TransactionStatus,
  TransactionType,
} from '@deropay/shared';
import { CryptoService } from '../../common/crypto/crypto.service';
import { DatabaseService, DbClient } from '../../database/database.service';
import { AuthService } from '../auth/auth.service';
import { JournalLineInput, LedgerService } from '../ledger/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface ExecuteTransactionRequest {
  actorUserId: string;
  pin?: string;
  skipPinCheck?: boolean;
  idempotencyKey?: string;
  endpoint?: string;
  txnType: TransactionType;
  amountMinor: bigint;
  currency?: string;
  senderWalletId?: string | null;
  receiverWalletId?: string | null;
  merchantId?: string | null;
  agentId?: string | null;
  note?: string;
  metadata?: Record<string, any>;
  overrideFeeMinor?: bigint;
  postCommit?: (client: DbClient, transactionId: string, referenceNo: string) => Promise<void>;
}

export interface ExecuteTransactionResult {
  transactionId: string;
  referenceNo: string;
  txnType: TransactionType;
  status: TransactionStatus;
  amount: string;
  fee: string;
  currency: string;
  txnTime: Date;
  replayed?: boolean;
}

@Injectable()
export class TransactionEngineService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly auth: AuthService,
    private readonly crypto: CryptoService,
    private readonly notifications: NotificationsService,
  ) {}

  private generateReferenceNo(txnType: TransactionType): string {
    const prefixMap: Record<string, string> = {
      SEND_MONEY: 'DP-SND',
      CASH_IN: 'DP-CIN',
      CASH_OUT: 'DP-COT',
      ADD_MONEY: 'DP-ADD',
      BANK_TRANSFER: 'DP-BNK',
      MERCHANT_PAYMENT: 'DP-MRC',
      MOBILE_RECHARGE: 'DP-RCH',
      BILL_PAYMENT: 'DP-BIL',
      REQUEST_PAYMENT: 'DP-REQ',
      REFUND: 'DP-RFD',
      REVERSAL: 'DP-REV',
      SETTLEMENT: 'DP-STL',
    };
    const prefix = prefixMap[txnType] ?? 'DP-TXN';
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    const ts = Date.now().toString(36).toUpperCase();
    return `${prefix}-${ts}-${rand}`;
  }

  async previewFee(txnType: TransactionType, amountMinor: bigint, merchantId?: string | null): Promise<bigint> {
    if (txnType === TransactionType.MERCHANT_PAYMENT && merchantId) {
      const mRes = await this.db.query<{ commission_rate_bps: number }>(
        'SELECT commission_rate_bps FROM merchants WHERE merchant_id = $1',
        [merchantId],
      );
      if (mRes.rows[0]) {
        return calculateBpsFee(amountMinor, 0n, mRes.rows[0].commission_rate_bps);
      }
    }

    const res = await this.db.query<{
      fixed_fee: string;
      percentage_bps: number;
      min_fee: string;
      max_fee: string;
    }>(
      `SELECT fixed_fee, percentage_bps, min_fee, max_fee
       FROM fee_structures
       WHERE txn_type = $1 AND is_active = TRUE AND min_amount <= $2 AND max_amount >= $2
       ORDER BY effective_from DESC LIMIT 1`,
      [txnType, amountMinor.toString()],
    );
    const rule = res.rows[0];
    if (!rule) return 0n;
    return calculateBpsFee(
      amountMinor,
      BigInt(rule.fixed_fee),
      rule.percentage_bps,
      BigInt(rule.min_fee),
      BigInt(rule.max_fee),
    );
  }

  private async enforceTransactionLimits(
    client: DbClient,
    kycTier: string,
    txnType: TransactionType,
    walletId: string,
    amountMinor: bigint,
  ): Promise<void> {
    const limRes = await client.query<{
      per_txn_min: string;
      per_txn_max: string;
      daily_max_amount: string;
      daily_max_count: number;
      monthly_max_amount: string;
    }>(
      'SELECT * FROM transaction_limits WHERE kyc_tier = $1 AND txn_type = $2',
      [kycTier, txnType],
    );
    const lim = limRes.rows[0];
    if (!lim) return;

    if (amountMinor < BigInt(lim.per_txn_min)) {
      throw new BadRequestException(
        `Amount is below minimum limit (${formatMinorUnits(lim.per_txn_min)})`,
      );
    }
    if (amountMinor > BigInt(lim.per_txn_max)) {
      throw new BadRequestException(
        `Amount exceeds per-transaction limit (${formatMinorUnits(lim.per_txn_max)}) for ${kycTier} KYC tier`,
      );
    }

    const usageRes = await client.query<{
      daily_amt: string;
      daily_cnt: string;
      monthly_amt: string;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN txn_time >= date_trunc('day', NOW()) THEN amount ELSE 0 END), 0) AS daily_amt,
         COALESCE(COUNT(CASE WHEN txn_time >= date_trunc('day', NOW()) THEN 1 END), 0) AS daily_cnt,
         COALESCE(SUM(CASE WHEN txn_time >= date_trunc('month', NOW()) THEN amount ELSE 0 END), 0) AS monthly_amt
       FROM transactions
       WHERE sender_wallet_id = $1 AND txn_type = $2 AND status = 'SUCCESSFUL'`,
      [walletId, txnType],
    );
    const usage = usageRes.rows[0];
    if (BigInt(usage.daily_amt) + amountMinor > BigInt(lim.daily_max_amount)) {
      throw new BadRequestException('Daily transaction volume limit exceeded');
    }
    if (Number(usage.daily_cnt) + 1 > lim.daily_max_count) {
      throw new BadRequestException('Daily transaction count limit exceeded');
    }
    if (BigInt(usage.monthly_amt) + amountMinor > BigInt(lim.monthly_max_amount)) {
      throw new BadRequestException('Monthly transaction volume limit exceeded');
    }
  }

  private async evaluateRiskRules(
    client: DbClient,
    userId: string,
    walletId: string | null,
    transactionId: string,
    txnType: TransactionType,
    amountMinor: bigint,
  ): Promise<void> {
    const rulesRes = await client.query<{
      rule_code: string;
      threshold_value: string;
      window_seconds: number;
      action: string;
    }>('SELECT * FROM risk_rules WHERE is_enabled = TRUE');

    for (const rule of rulesRes.rows) {
      if (rule.rule_code === 'LARGE_SINGLE_TRANSFER' && amountMinor >= BigInt(rule.threshold_value)) {
        await client.query(
          `INSERT INTO fraud_alerts (user_id, transaction_id, rule_code, risk_score, severity, details)
           VALUES ($1, $2, $3, 72, 'HIGH', $4)`,
          [
            userId,
            transactionId,
            rule.rule_code,
            JSON.stringify({ txnType, amountMinor: amountMinor.toString() }),
          ],
        );
        if (rule.action === 'BLOCK') {
          throw new ForbiddenException('Transaction blocked by high-value risk policy');
        }
      }

      if (rule.rule_code === 'HIGH_VELOCITY_TXN' && walletId) {
        const cntRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*) AS cnt FROM transactions
           WHERE sender_wallet_id = $1 AND txn_time >= NOW() - ($2 || ' seconds')::interval`,
          [walletId, rule.window_seconds],
        );
        if (Number(cntRes.rows[0]?.cnt ?? 0) >= Number(rule.threshold_value)) {
          await client.query(
            `INSERT INTO fraud_alerts (user_id, transaction_id, rule_code, risk_score, severity, details)
             VALUES ($1, $2, $3, 85, 'CRITICAL', $4)`,
            [
              userId,
              transactionId,
              rule.rule_code,
              JSON.stringify({ count: cntRes.rows[0].cnt, windowSeconds: rule.window_seconds }),
            ],
          );
          if (rule.action === 'BLOCK') {
            throw new ForbiddenException('Transaction velocity threshold exceeded');
          }
        }
      }

      if (rule.rule_code === 'RAPID_CASHIN_CASHOUT' && txnType === TransactionType.CASH_OUT && walletId) {
        const recentCashIn = await client.query<{ cnt: string }>(
          `SELECT COUNT(*) AS cnt FROM transactions
           WHERE receiver_wallet_id = $1 AND txn_type = 'CASH_IN' AND status = 'SUCCESSFUL'
             AND txn_time >= NOW() - ($2 || ' seconds')::interval`,
          [walletId, rule.window_seconds],
        );
        if (Number(recentCashIn.rows[0]?.cnt ?? 0) > 0) {
          await client.query(
            `INSERT INTO fraud_alerts (user_id, transaction_id, rule_code, risk_score, severity, details)
             VALUES ($1, $2, $3, 78, 'HIGH', $4)`,
            [userId, transactionId, rule.rule_code, JSON.stringify({ rapidCashOutAfterCashIn: true })],
          );
          if (rule.action === 'BLOCK') {
            throw new ForbiddenException('Rapid cash-in followed by cash-out blocked by risk policy');
          }
        }
      }
    }
  }

  /**
   * Executes the full 15-step ACID financial transaction lifecycle.
   */
  async execute(req: ExecuteTransactionRequest): Promise<ExecuteTransactionResult> {
    if (req.amountMinor <= 0n) {
      throw new BadRequestException('Transaction amount must be positive');
    }

    const currency = req.currency || 'BDT';
    const requestHash = this.crypto.sha256(
      JSON.stringify({
        actorUserId: req.actorUserId,
        txnType: req.txnType,
        amount: req.amountMinor.toString(),
        senderWalletId: req.senderWalletId ?? null,
        receiverWalletId: req.receiverWalletId ?? null,
        merchantId: req.merchantId ?? null,
        agentId: req.agentId ?? null,
        currency,
      }),
    );

    // Step 2: Check idempotency key before acquiring wallet locks
    if (req.idempotencyKey) {
      const existingIdem = await this.db.query<{
        request_hash: string;
        response_status: number | null;
        response_body: ExecuteTransactionResult | null;
      }>('SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE idempotency_key = $1', [
        req.idempotencyKey,
      ]);

      const hit = existingIdem.rows[0];
      if (hit) {
        if (hit.request_hash !== requestHash) {
          throw new ConflictException('Idempotency-Key reused with different request payload');
        }
        if (hit.response_body) {
          return { ...hit.response_body, replayed: true };
        }
      }
    }

    const feeMinor =
      req.overrideFeeMinor !== undefined
        ? req.overrideFeeMinor
        : await this.previewFee(req.txnType, req.amountMinor, req.merchantId);

    const notificationQueue: Array<{
      userId: string;
      eventType: string;
      title: string;
      body: string;
      referenceId: string;
    }> = [];

    // Step 4: PIN verification before opening wallet-locking transaction
    if (!req.skipPinCheck) {
      if (!req.pin) {
        throw new BadRequestException('Transaction PIN is required');
      }
      await this.auth.verifyUserPinStandalone(req.actorUserId, req.pin);
    }

    const result = await this.db.withTransaction(async (client) => {
      // Lock idempotency key inside transaction to serialize identical concurrent retries
      if (req.idempotencyKey) {
        await client.query(
          `INSERT INTO idempotency_keys (idempotency_key, user_id, endpoint, request_hash, locked_until)
           VALUES ($1, $2, $3, $4, NOW() + INTERVAL '5 minutes')
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [req.idempotencyKey, req.actorUserId, req.endpoint ?? req.txnType, requestHash],
        );

        const lockedIdem = await client.query<{
          request_hash: string;
          response_body: ExecuteTransactionResult | null;
        }>('SELECT request_hash, response_body FROM idempotency_keys WHERE idempotency_key = $1 FOR UPDATE', [
          req.idempotencyKey,
        ]);

        if (lockedIdem.rows[0].request_hash !== requestHash) {
          throw new ConflictException('Idempotency-Key reused with different payload');
        }
        if (lockedIdem.rows[0].response_body) {
          return { ...lockedIdem.rows[0].response_body, replayed: true };
        }
      }

      // Step 5-7: Deterministic ordered row locking on involved wallets
      const walletIdsToLock = Array.from(
        new Set([req.senderWalletId, req.receiverWalletId].filter((id): id is string => Boolean(id))),
      ).sort();

      if (walletIdsToLock.length === 0) {
        throw new BadRequestException('At least one wallet must be involved in the transaction');
      }

      const lockedWalletsRes = await client.query<{
        wallet_id: string;
        user_id: string;
        balance: string;
        currency: string;
        status: string;
        user_status: string;
        kyc_tier: string;
      }>(
        `SELECT w.wallet_id, w.user_id, w.balance, w.currency, w.status, u.status AS user_status, u.kyc_tier
         FROM wallets w
         JOIN users u ON u.user_id = w.user_id
         WHERE w.wallet_id = ANY($1::uuid[])
         ORDER BY w.wallet_id ASC
         FOR UPDATE`,
        [walletIdsToLock],
      );

      const walletMap = new Map(lockedWalletsRes.rows.map((w) => [w.wallet_id, w]));

      for (const wid of walletIdsToLock) {
        const w = walletMap.get(wid);
        if (!w) throw new NotFoundException(`Wallet ${wid} not found`);
        if (w.status !== 'ACTIVE') {
          throw new ForbiddenException(`Wallet is ${w.status} and cannot process transactions`);
        }
        if (w.user_status !== 'ACTIVE' && w.user_status !== 'PENDING_KYC') {
          throw new ForbiddenException(`Account status is ${w.user_status}`);
        }
        if (w.currency !== currency) {
          throw new BadRequestException(`Wallet currency mismatch: expected ${currency}`);
        }
      }

      const senderWallet = req.senderWalletId ? walletMap.get(req.senderWalletId)! : null;
      const receiverWallet = req.receiverWalletId ? walletMap.get(req.receiverWalletId)! : null;

      if (senderWallet && receiverWallet && senderWallet.wallet_id === receiverWallet.wallet_id) {
        throw new BadRequestException('Sender and receiver wallets cannot be the same');
      }

      // Step 8-9: Enforce KYC limits on outbound user wallet (skip limit check for system settlement)
      if (senderWallet && req.txnType !== TransactionType.SETTLEMENT && req.txnType !== TransactionType.CASH_IN) {
        await this.enforceTransactionLimits(
          client,
          senderWallet.kyc_tier,
          req.txnType,
          senderWallet.wallet_id,
          req.amountMinor,
        );
      }

      // Step 11: Compute sender debit & check available balance minus active holds
      const senderDebitsFeeSeparately = req.txnType !== TransactionType.MERCHANT_PAYMENT;
      const totalSenderDebit =
        req.txnType === TransactionType.CASH_IN
          ? req.amountMinor
          : senderDebitsFeeSeparately
            ? req.amountMinor + feeMinor
            : req.amountMinor;

      if (senderWallet) {
        const holdsRes = await client.query<{ held: string }>(
          `SELECT COALESCE(SUM(amount), 0) AS held FROM wallet_holds WHERE wallet_id = $1 AND status = 'ACTIVE'`,
          [senderWallet.wallet_id],
        );
        const activeHolds = BigInt(holdsRes.rows[0]?.held ?? 0);
        const available = BigInt(senderWallet.balance) - activeHolds;

        if (available < totalSenderDebit) {
          throw new BadRequestException(
            `Insufficient wallet balance. Available: ${formatMinorUnits(available, currency)}, Required: ${formatMinorUnits(totalSenderDebit, currency)}`,
          );
        }
      }

      // Step 12: Create transaction record
      const referenceNo = this.generateReferenceNo(req.txnType);
      const txnInsert = await client.query<{ transaction_id: string; txn_time: Date }>(
        `INSERT INTO transactions (
          reference_no, sender_wallet_id, receiver_wallet_id, merchant_id, agent_id,
          amount, fee, currency, txn_type, status, idempotency_key, note, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PROCESSING', $10, $11, $12)
        RETURNING transaction_id, txn_time`,
        [
          referenceNo,
          req.senderWalletId ?? null,
          req.receiverWalletId ?? null,
          req.merchantId ?? null,
          req.agentId ?? null,
          req.amountMinor.toString(),
          feeMinor.toString(),
          currency,
          req.txnType,
          req.idempotencyKey ?? null,
          req.note ?? null,
          JSON.stringify(req.metadata ?? {}),
        ],
      );
      const transactionId = txnInsert.rows[0].transaction_id;
      const txnTime = txnInsert.rows[0].txn_time;

      await client.query(
        `INSERT INTO transaction_status_history (transaction_id, from_status, to_status, reason, changed_by)
         VALUES ($1, NULL, 'PROCESSING', 'Transaction initiated', $2)`,
        [transactionId, req.actorUserId],
      );

      // Step 10: Run fraud & velocity risk checks
      await this.evaluateRiskRules(
        client,
        req.actorUserId,
        senderWallet?.wallet_id ?? null,
        transactionId,
        req.txnType,
        req.amountMinor,
      );

      // Step 13: Build balanced double-entry journal lines & calculate exact wallet balance deltas
      const journalLines: JournalLineInput[] = [];
      let senderDelta = 0n;
      let receiverDelta = 0n;

      switch (req.txnType) {
        case TransactionType.SEND_MONEY:
        case TransactionType.REQUEST_PAYMENT: {
          journalLines.push({
            walletId: senderWallet!.wallet_id,
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor + feeMinor,
            currency,
          });
          journalLines.push({
            walletId: receiverWallet!.wallet_id,
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -(req.amountMinor + feeMinor);
          receiverDelta = req.amountMinor;
          break;
        }

        case TransactionType.CASH_IN: {
          journalLines.push({
            walletId: senderWallet!.wallet_id, // Agent wallet
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor,
            currency,
          });
          journalLines.push({
            walletId: receiverWallet!.wallet_id, // Customer wallet
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          senderDelta = -req.amountMinor;
          receiverDelta = req.amountMinor;

          // Agent commission posting
          const agentRes = await client.query<{ commission_rate_bps: number }>(
            'SELECT commission_rate_bps FROM agents WHERE agent_id = $1',
            [req.agentId],
          );
          const rateBps = agentRes.rows[0]?.commission_rate_bps ?? 40;
          const commissionMinor = calculateBpsFee(req.amountMinor, 0n, rateBps);
          if (commissionMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:AGENT_COMM_EXPENSE',
              entryType: LedgerEntryType.DEBIT,
              amount: commissionMinor,
              currency,
            });
            journalLines.push({
              walletId: senderWallet!.wallet_id,
              entryType: LedgerEntryType.CREDIT,
              amount: commissionMinor,
              currency,
            });
            senderDelta += commissionMinor;

            await client.query(
              `INSERT INTO agent_commissions (agent_id, transaction_id, commission_amount, rate_bps, status)
               VALUES ($1, $2, $3, $4, 'PAID')`,
              [req.agentId, transactionId, commissionMinor.toString(), rateBps],
            );
          }
          break;
        }

        case TransactionType.CASH_OUT: {
          journalLines.push({
            walletId: senderWallet!.wallet_id, // Customer wallet
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor + feeMinor,
            currency,
          });
          journalLines.push({
            walletId: receiverWallet!.wallet_id, // Agent wallet
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -(req.amountMinor + feeMinor);
          receiverDelta = req.amountMinor;

          // Agent commission from cash-out fee
          const agentRes = await client.query<{ commission_rate_bps: number }>(
            'SELECT commission_rate_bps FROM agents WHERE agent_id = $1',
            [req.agentId],
          );
          const rateBps = agentRes.rows[0]?.commission_rate_bps ?? 40;
          const commissionMinor = calculateBpsFee(req.amountMinor, 0n, rateBps);
          if (commissionMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:AGENT_COMM_EXPENSE',
              entryType: LedgerEntryType.DEBIT,
              amount: commissionMinor,
              currency,
            });
            journalLines.push({
              walletId: receiverWallet!.wallet_id,
              entryType: LedgerEntryType.CREDIT,
              amount: commissionMinor,
              currency,
            });
            receiverDelta += commissionMinor;

            await client.query(
              `INSERT INTO agent_commissions (agent_id, transaction_id, commission_amount, rate_bps, status)
               VALUES ($1, $2, $3, $4, 'PAID')`,
              [req.agentId, transactionId, commissionMinor.toString(), rateBps],
            );
          }
          break;
        }

        case TransactionType.ADD_MONEY: {
          journalLines.push({
            accountCode: 'SYS:BANK_CLEARING',
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor,
            currency,
          });
          journalLines.push({
            walletId: receiverWallet!.wallet_id,
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          receiverDelta = req.amountMinor;
          break;
        }

        case TransactionType.BANK_TRANSFER:
        case TransactionType.SETTLEMENT: {
          journalLines.push({
            walletId: senderWallet!.wallet_id,
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor + feeMinor,
            currency,
          });
          journalLines.push({
            accountCode: 'SYS:BANK_CLEARING',
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -(req.amountMinor + feeMinor);
          break;
        }

        case TransactionType.MERCHANT_PAYMENT: {
          const merchantNet = req.amountMinor - feeMinor;
          journalLines.push({
            walletId: senderWallet!.wallet_id,
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor,
            currency,
          });
          journalLines.push({
            walletId: receiverWallet!.wallet_id,
            entryType: LedgerEntryType.CREDIT,
            amount: merchantNet,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -req.amountMinor;
          receiverDelta = merchantNet;
          break;
        }

        case TransactionType.MOBILE_RECHARGE: {
          journalLines.push({
            walletId: senderWallet!.wallet_id,
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor + feeMinor,
            currency,
          });
          journalLines.push({
            accountCode: 'SYS:TELCO_CLEARING',
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -(req.amountMinor + feeMinor);
          break;
        }

        case TransactionType.BILL_PAYMENT: {
          journalLines.push({
            walletId: senderWallet!.wallet_id,
            entryType: LedgerEntryType.DEBIT,
            amount: req.amountMinor + feeMinor,
            currency,
          });
          journalLines.push({
            accountCode: 'SYS:BILLER_CLEARING',
            entryType: LedgerEntryType.CREDIT,
            amount: req.amountMinor,
            currency,
          });
          if (feeMinor > 0n) {
            journalLines.push({
              accountCode: 'SYS:FEE_REVENUE',
              entryType: LedgerEntryType.CREDIT,
              amount: feeMinor,
              currency,
            });
          }
          senderDelta = -(req.amountMinor + feeMinor);
          break;
        }

        default:
          throw new BadRequestException(`Unsupported transaction type: ${req.txnType}`);
      }

      await this.ledger.postJournalEntry(client, {
        transactionId,
        referenceNo,
        description: `${req.txnType} (${referenceNo})`,
        createdBy: req.actorUserId,
        lines: journalLines,
      });

      // Step 14: Atomically update cached wallet balances
      if (senderWallet && senderDelta !== 0n) {
        const nextSenderBalance = BigInt(senderWallet.balance) + senderDelta;
        if (nextSenderBalance < 0n) {
          throw new BadRequestException('Transaction would result in negative wallet balance');
        }
        await client.query(
          'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE wallet_id = $2',
          [nextSenderBalance.toString(), senderWallet.wallet_id],
        );

        if (req.agentId && req.txnType === TransactionType.CASH_IN) {
          await client.query(
            `INSERT INTO agent_liquidity_logs (agent_id, wallet_id, delta_amount, balance_after, reason, reference_txn_id)
             VALUES ($1, $2, $3, $4, 'CASH_IN_PROCESSED', $5)`,
            [req.agentId, senderWallet.wallet_id, senderDelta.toString(), nextSenderBalance.toString(), transactionId],
          );
        }
      }

      if (receiverWallet && receiverDelta !== 0n) {
        const nextReceiverBalance = BigInt(receiverWallet.balance) + receiverDelta;
        await client.query(
          'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE wallet_id = $2',
          [nextReceiverBalance.toString(), receiverWallet.wallet_id],
        );

        if (req.agentId && req.txnType === TransactionType.CASH_OUT) {
          await client.query(
            `INSERT INTO agent_liquidity_logs (agent_id, wallet_id, delta_amount, balance_after, reason, reference_txn_id)
             VALUES ($1, $2, $3, $4, 'CASH_OUT_PROCESSED', $5)`,
            [req.agentId, receiverWallet.wallet_id, receiverDelta.toString(), nextReceiverBalance.toString(), transactionId],
          );
        }
      }

      if (req.postCommit) {
        await req.postCommit(client, transactionId, referenceNo);
      }

      await client.query(`UPDATE transactions SET status = 'SUCCESSFUL' WHERE transaction_id = $1`, [
        transactionId,
      ]);
      await client.query(
        `INSERT INTO transaction_status_history (transaction_id, from_status, to_status, reason, changed_by)
         VALUES ($1, 'PROCESSING', 'SUCCESSFUL', 'Ledger posted and committed', $2)`,
        [transactionId, req.actorUserId],
      );

      const responsePayload: ExecuteTransactionResult = {
        transactionId,
        referenceNo,
        txnType: req.txnType,
        status: TransactionStatus.SUCCESSFUL,
        amount: req.amountMinor.toString(),
        fee: feeMinor.toString(),
        currency,
        txnTime,
      };

      if (req.idempotencyKey) {
        await client.query(
          `UPDATE idempotency_keys SET response_status = 200, response_body = $1 WHERE idempotency_key = $2`,
          [JSON.stringify(responsePayload), req.idempotencyKey],
        );
      }

      if (senderWallet) {
        notificationQueue.push({
          userId: senderWallet.user_id,
          eventType: `${req.txnType}_DEBIT`,
          title: `${req.txnType.replace(/_/g, ' ')} Successful`,
          body: `${formatMinorUnits(req.amountMinor, currency)} debited (Fee: ${formatMinorUnits(feeMinor, currency)}). Ref: ${referenceNo}`,
          referenceId: transactionId,
        });
      }
      if (receiverWallet) {
        const creditedAmt =
          req.txnType === TransactionType.MERCHANT_PAYMENT ? req.amountMinor - feeMinor : req.amountMinor;
        notificationQueue.push({
          userId: receiverWallet.user_id,
          eventType: `${req.txnType}_CREDIT`,
          title: 'Money Received',
          body: `${formatMinorUnits(creditedAmt, currency)} credited to your wallet. Ref: ${referenceNo}`,
          referenceId: transactionId,
        });
      }

      return responsePayload;
    });

    // Step 15: Post-commit real-time notifications
    if (!result.replayed) {
      for (const n of notificationQueue) {
        await this.notifications.send(n);
      }
    }

    return result;
  }

  /**
   * Executes an atomic Refund or Reversal by posting an inverse double-entry journal
   * without mutating historical journal lines.
   */
  async executeRefundOrReversal(params: {
    originalTransactionId: string;
    actorUserId: string;
    mode: 'REFUND' | 'REVERSAL';
    reason: string;
  }) {
    const { originalTransactionId, actorUserId, mode, reason } = params;

    const notifTargets: Array<{ userId: string; title: string; body: string; refId: string }> = [];

    const out = await this.db.withTransaction(async (client) => {
      const origRes = await client.query<{
        transaction_id: string;
        reference_no: string;
        sender_wallet_id: string | null;
        receiver_wallet_id: string | null;
        merchant_id: string | null;
        agent_id: string | null;
        amount: string;
        fee: string;
        currency: string;
        txn_type: string;
        status: string;
      }>('SELECT * FROM transactions WHERE transaction_id = $1 FOR UPDATE', [originalTransactionId]);

      const orig = origRes.rows[0];
      if (!orig) throw new NotFoundException('Original transaction not found');
      if (orig.status !== 'SUCCESSFUL') {
        throw new BadRequestException(`Cannot ${mode.toLowerCase()} transaction in status ${orig.status}`);
      }

      const jeOrig = await client.query<{ journal_entry_id: string }>(
        'SELECT journal_entry_id FROM journal_entries WHERE transaction_id = $1',
        [orig.transaction_id],
      );
      if (!jeOrig.rows[0]) {
        throw new BadRequestException('Original journal entry missing');
      }

      const origLinesRes = await client.query<{
        ledger_account_id: string;
        account_code: string;
        wallet_id: string | null;
        entry_type: 'DEBIT' | 'CREDIT';
        amount: string;
        currency: string;
      }>(
        `SELECT jl.ledger_account_id, la.account_code, la.wallet_id, jl.entry_type, jl.amount, jl.currency
         FROM journal_lines jl
         JOIN ledger_accounts la ON la.ledger_account_id = jl.ledger_account_id
         WHERE jl.journal_entry_id = $1`,
        [jeOrig.rows[0].journal_entry_id],
      );

      // Lock all involved wallets in sorted order
      const walletIds = Array.from(
        new Set(origLinesRes.rows.map((l) => l.wallet_id).filter((id): id is string => Boolean(id))),
      ).sort();

      const walletBalances = new Map<string, { balance: bigint; userId: string }>();
      if (walletIds.length > 0) {
        const wRows = await client.query<{ wallet_id: string; user_id: string; balance: string }>(
          'SELECT wallet_id, user_id, balance FROM wallets WHERE wallet_id = ANY($1::uuid[]) ORDER BY wallet_id ASC FOR UPDATE',
          [walletIds],
        );
        for (const w of wRows.rows) {
          walletBalances.set(w.wallet_id, { balance: BigInt(w.balance), userId: w.user_id });
        }
      }

      // Compute inverse journal lines and balance deltas
      const inverseLines: JournalLineInput[] = [];
      const walletDeltas = new Map<string, bigint>();

      for (const line of origLinesRes.rows) {
        const amt = BigInt(line.amount);
        const inverseType =
          line.entry_type === 'DEBIT' ? LedgerEntryType.CREDIT : LedgerEntryType.DEBIT;
        inverseLines.push({
          ...(line.wallet_id ? { walletId: line.wallet_id } : { accountCode: line.account_code }),
          entryType: inverseType,
          amount: amt,
          currency: line.currency,
        });

        if (line.wallet_id) {
          const currentDelta = walletDeltas.get(line.wallet_id) ?? 0n;
          const delta = inverseType === LedgerEntryType.CREDIT ? amt : -amt;
          walletDeltas.set(line.wallet_id, currentDelta + delta);
        }
      }

      // Verify no wallet goes negative
      for (const [wid, delta] of walletDeltas.entries()) {
        const current = walletBalances.get(wid)!.balance;
        if (current + delta < 0n) {
          throw new BadRequestException(
            'Counterparty wallet has insufficient funds to process refund/reversal',
          );
        }
      }

      const txnType = mode === 'REFUND' ? TransactionType.REFUND : TransactionType.REVERSAL;
      const refNo = this.generateReferenceNo(txnType);

      const newTxnRes = await client.query<{ transaction_id: string; txn_time: Date }>(
        `INSERT INTO transactions (
          reference_no, sender_wallet_id, receiver_wallet_id, merchant_id, agent_id,
          amount, fee, currency, txn_type, status, note, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, 'SUCCESSFUL', $9, $10)
        RETURNING transaction_id, txn_time`,
        [
          refNo,
          orig.receiver_wallet_id,
          orig.sender_wallet_id,
          orig.merchant_id,
          orig.agent_id,
          orig.amount,
          orig.currency,
          txnType,
          reason,
          JSON.stringify({ originalTransactionId: orig.transaction_id }),
        ],
      );
      const newTxnId = newTxnRes.rows[0].transaction_id;

      await this.ledger.postJournalEntry(client, {
        transactionId: newTxnId,
        referenceNo: refNo,
        description: `${mode} of ${orig.reference_no}: ${reason}`,
        createdBy: actorUserId,
        lines: inverseLines,
      });

      for (const [wid, delta] of walletDeltas.entries()) {
        const entry = walletBalances.get(wid)!;
        const nextBal = entry.balance + delta;
        await client.query('UPDATE wallets SET balance = $1, updated_at = NOW() WHERE wallet_id = $2', [
          nextBal.toString(),
          wid,
        ]);
        notifTargets.push({
          userId: entry.userId,
          title: `${mode} Processed`,
          body: `${orig.reference_no} has been ${mode === 'REFUND' ? 'refunded' : 'reversed'}. Ref: ${refNo}`,
          refId: newTxnId,
        });
      }

      const nextOrigStatus = mode === 'REFUND' ? 'REFUNDED' : 'REVERSED';
      await client.query('UPDATE transactions SET status = $1 WHERE transaction_id = $2', [
        nextOrigStatus,
        orig.transaction_id,
      ]);
      await client.query(
        `INSERT INTO transaction_status_history (transaction_id, from_status, to_status, reason, changed_by)
         VALUES ($1, 'SUCCESSFUL', $2, $3, $4)`,
        [orig.transaction_id, nextOrigStatus, reason, actorUserId],
      );

      return {
        refundTransactionId: newTxnId,
        referenceNo: refNo,
        originalTransactionId: orig.transaction_id,
        status: nextOrigStatus,
      };
    });

    for (const n of notifTargets) {
      await this.notifications.send({
        userId: n.userId,
        eventType: mode,
        title: n.title,
        body: n.body,
        referenceId: n.refId,
      });
    }

    return out;
  }
}
