import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { LedgerEntryType } from '@deropay/shared';
import { DatabaseService, DbClient } from '../../database/database.service';

export interface JournalLineInput {
  accountCode?: string;
  walletId?: string;
  entryType: LedgerEntryType;
  amount: bigint;
  currency?: string;
}

export interface PostJournalInput {
  transactionId: string | null;
  referenceNo: string;
  description: string;
  createdBy?: string | null;
  lines: JournalLineInput[];
}

@Injectable()
export class LedgerService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Resolves a ledger_account_id inside the active DB transaction.
   */
  private async resolveLedgerAccountId(
    client: DbClient,
    line: JournalLineInput,
  ): Promise<string> {
    if (line.walletId) {
      const res = await client.query<{ ledger_account_id: string }>(
        'SELECT ledger_account_id FROM ledger_accounts WHERE wallet_id = $1',
        [line.walletId],
      );
      if (res.rows[0]) return res.rows[0].ledger_account_id;

      const ins = await client.query<{ ledger_account_id: string }>(
        `INSERT INTO ledger_accounts (account_code, account_name, account_category, normal_balance, wallet_id, currency, is_system)
         VALUES ($1, $2, 'LIABILITY', 'CREDIT', $3, $4, FALSE)
         RETURNING ledger_account_id`,
        [`USER_WALLET:${line.walletId}`, `Wallet ${line.walletId}`, line.walletId, line.currency ?? 'BDT'],
      );
      return ins.rows[0].ledger_account_id;
    }

    if (line.accountCode) {
      const res = await client.query<{ ledger_account_id: string }>(
        'SELECT ledger_account_id FROM ledger_accounts WHERE account_code = $1',
        [line.accountCode],
      );
      if (!res.rows[0]) {
        throw new InternalServerErrorException(`System ledger account missing: ${line.accountCode}`);
      }
      return res.rows[0].ledger_account_id;
    }

    throw new BadRequestException('Journal line must specify either walletId or accountCode');
  }

  /**
   * Posts a strictly balanced double-entry journal entry.
   * Rejects any unbalanced or zero/negative entries before touching the database.
   */
  async postJournalEntry(client: DbClient, input: PostJournalInput): Promise<string> {
    if (!input.lines || input.lines.length < 2) {
      throw new BadRequestException('A double-entry journal requires at least 2 lines');
    }

    let totalDebits = 0n;
    let totalCredits = 0n;

    for (const line of input.lines) {
      if (line.amount <= 0n) {
        throw new BadRequestException('Journal line amount must be strictly positive');
      }
      if (line.entryType === LedgerEntryType.DEBIT) {
        totalDebits += line.amount;
      } else {
        totalCredits += line.amount;
      }
    }

    if (totalDebits <= 0n || totalDebits !== totalCredits) {
      throw new InternalServerErrorException(
        `Unbalanced double-entry journal rejected: debits=${totalDebits} credits=${totalCredits}`,
      );
    }

    const jeRes = await client.query<{ journal_entry_id: string }>(
      `INSERT INTO journal_entries (transaction_id, reference_no, description, entry_status, created_by)
       VALUES ($1, $2, $3, 'POSTED', $4)
       RETURNING journal_entry_id`,
      [input.transactionId, input.referenceNo, input.description, input.createdBy ?? null],
    );
    const journalEntryId = jeRes.rows[0].journal_entry_id;

    for (const line of input.lines) {
      const ledgerAccountId = await this.resolveLedgerAccountId(client, line);
      await client.query(
        `INSERT INTO journal_lines (journal_entry_id, ledger_account_id, entry_type, amount, currency)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          journalEntryId,
          ledgerAccountId,
          line.entryType,
          line.amount.toString(),
          line.currency ?? 'BDT',
        ],
      );
    }

    return journalEntryId;
  }

  /**
   * Reconciles all wallet cached balances against underlying journal_lines
   * and verifies global double-entry debit == credit equilibrium.
   */
  async reconcileAllWallets(adminId?: string | null) {
    const [walletRows, globalRows] = await Promise.all([
      this.db.query<{
        wallet_id: string;
        cached_balance: string;
        ledger_balance: string;
      }>(`
        SELECT w.wallet_id,
               w.balance AS cached_balance,
               COALESCE(SUM(CASE WHEN jl.entry_type = 'CREDIT' THEN jl.amount ELSE -jl.amount END), 0) AS ledger_balance
        FROM wallets w
        LEFT JOIN ledger_accounts la ON la.wallet_id = w.wallet_id
        LEFT JOIN journal_lines jl ON jl.ledger_account_id = la.ledger_account_id
        GROUP BY w.wallet_id, w.balance
      `),
      this.db.query<{ total_debits: string; total_credits: string }>(`
        SELECT
          COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount ELSE 0 END), 0) AS total_debits,
          COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE 0 END), 0) AS total_credits
        FROM journal_lines
      `),
    ]);

    const mismatches = walletRows.rows
      .filter((r) => BigInt(r.cached_balance) !== BigInt(r.ledger_balance))
      .map((r) => ({
        walletId: r.wallet_id,
        cachedBalance: r.cached_balance,
        ledgerBalance: r.ledger_balance,
      }));

    const totalDebits = BigInt(globalRows.rows[0]?.total_debits ?? 0);
    const totalCredits = BigInt(globalRows.rows[0]?.total_credits ?? 0);
    const isBalanced = mismatches.length === 0 && totalDebits === totalCredits;

    const runRes = await this.db.query(
      `INSERT INTO reconciliation_runs (
        total_wallets_checked, mismatched_wallets, total_ledger_debits, total_ledger_credits, status, report_json, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *`,
      [
        walletRows.rows.length,
        mismatches.length,
        totalDebits.toString(),
        totalCredits.toString(),
        isBalanced ? 'BALANCED' : 'MISMATCH_FOUND',
        JSON.stringify({ mismatches }),
        adminId ?? null,
      ],
    );

    return runRes.rows[0];
  }
}
