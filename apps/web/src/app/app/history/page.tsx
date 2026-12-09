'use client';

import React, { useEffect, useState } from 'react';
import { Download, FileText, Search, ShieldAlert, X } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { useApp } from '@/context/AppContext';
import { apiFetch, getApiBaseUrl, getStoredTokens } from '@/lib/api';

export default function HistoryPage() {
  const { profile, formatMoney } = useApp();
  const [txns, setTxns] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [txnType, setTxnType] = useState('');
  const [status, setStatus] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<any>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [feedback, setFeedback] = useState('');

  const bdtWalletId = profile?.wallets?.find((w) => w.currency === 'BDT')?.wallet_id;

  const loadHistory = async () => {
    const params = new URLSearchParams({ limit: '50' });
    if (search) params.set('search', search);
    if (txnType) params.set('txnType', txnType);
    if (status) params.set('status', status);
    const res = await apiFetch<{ items: any[] }>(`/transactions?${params.toString()}`);
    setTxns(res.items || []);
  };

  useEffect(() => {
    loadHistory().catch(() => {});
  }, [txnType, status]);

  const inspectTransaction = async (id: string) => {
    const detail = await apiFetch(`/transactions/${id}`);
    setSelectedDetail(detail);
    setFeedback('');
  };

  const downloadCsv = async () => {
    const { accessToken } = getStoredTokens();
    const res = await fetch(`${getApiBaseUrl()}/statements/export.csv`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DeroPay-Statement.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async (id: string, refNo: string) => {
    const { accessToken } = getStoredTokens();
    const res = await fetch(`${getApiBaseUrl()}/transactions/${id}/receipt.pdf`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DeroPay-Receipt-${refNo}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const requestRefund = async (transactionId: string) => {
    try {
      await apiFetch('/refunds', {
        method: 'POST',
        body: JSON.stringify({ transactionId, reason: disputeReason || 'Customer requested refund' }),
      });
      setFeedback('Refund request submitted!');
    } catch (ex: any) {
      setFeedback(ex.message);
    }
  };

  const openDispute = async (transactionId: string) => {
    try {
      await apiFetch('/disputes', {
        method: 'POST',
        body: JSON.stringify({
          transactionId,
          reasonCode: 'TRANSACTION_DISPUTE',
          description: disputeReason || 'Customer opened dispute for review',
        }),
      });
      setFeedback('Dispute opened with Support Desk!');
    } catch (ex: any) {
      setFeedback(ex.message);
    }
  };

  return (
    <MobileShell title="Transaction History">
      <div className="space-y-3.5">
        <div className="dp-card p-3 space-y-2.5">
          <div className="flex gap-2">
            <input
              placeholder="Search Ref ID, name, or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <button
              onClick={loadHistory}
              className="px-3 rounded-xl bg-[#E2136E] text-white text-xs font-bold flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={txnType}
              onChange={(e) => setTxnType(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
            >
              <option value="">All Types</option>
              <option value="SEND_MONEY">Send Money</option>
              <option value="CASH_IN">Cash In</option>
              <option value="CASH_OUT">Cash Out</option>
              <option value="ADD_MONEY">Add Money</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="MERCHANT_PAYMENT">Merchant Pay</option>
              <option value="MOBILE_RECHARGE">Mobile Recharge</option>
              <option value="BILL_PAYMENT">Bill Payment</option>
              <option value="REFUND">Refund</option>
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
            >
              <option value="">All Statuses</option>
              <option value="SUCCESSFUL">Successful</option>
              <option value="PENDING">Pending</option>
              <option value="PROCESSING">Processing</option>
              <option value="FAILED">Failed</option>
              <option value="REFUNDED">Refunded</option>
              <option value="REVERSED">Reversed</option>
            </select>
          </div>
          <button
            onClick={downloadCsv}
            className="w-full py-2 rounded-xl border border-[#E2136E] text-[#E2136E] text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Download CSV Statement
          </button>
        </div>

        <div className="dp-card divide-y divide-[var(--dp-border)]">
          {txns.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--dp-muted)]">
              No transactions match your filters.
            </div>
          ) : (
            txns.map((tx) => {
              const isCredit = tx.receiver_wallet_id === bdtWalletId;
              return (
                <button
                  key={tx.transaction_id}
                  onClick={() => inspectTransaction(tx.transaction_id)}
                  className="w-full text-left p-3.5 hover:bg-black/5 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-bold">{tx.txn_type.replace(/_/g, ' ')}</div>
                    <div className="text-[11px] font-mono text-[var(--dp-muted)]">{tx.reference_no}</div>
                    <div className="text-[10px] text-[var(--dp-muted)]">
                      {new Date(tx.txn_time).toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-xs font-extrabold tabular-nums ${
                        isCredit ? 'text-emerald-600' : 'text-[#E2136E]'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatMoney(tx.amount, tx.currency)}
                    </div>
                    <div className="text-[10px] text-[var(--dp-muted)]">
                      Fee: {formatMoney(tx.fee, tx.currency)} • {tx.status}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Transaction Detail & Ledger Drawer */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="dp-card w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm">Transaction & Ledger Proof</div>
              <button onClick={() => setSelectedDetail(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs space-y-1.5 border-b border-[var(--dp-border)] pb-3">
              <div className="flex justify-between">
                <span className="text-[var(--dp-muted)]">Reference</span>
                <span className="font-mono font-bold">{selectedDetail.transaction.reference_no}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--dp-muted)]">Amount</span>
                <span className="font-bold tabular-nums">
                  {formatMoney(selectedDetail.transaction.amount, selectedDetail.transaction.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--dp-muted)]">Fee</span>
                <span className="tabular-nums">
                  {formatMoney(selectedDetail.transaction.fee, selectedDetail.transaction.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--dp-muted)]">Status</span>
                <span className="font-bold">{selectedDetail.transaction.status}</span>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase text-[var(--dp-muted)] mb-1.5">
                Double-Entry Journal Lines
              </div>
              <div className="space-y-1 text-[11px]">
                {selectedDetail.ledgerEntries.map((jl: any) => (
                  <div key={jl.journal_line_id} className="flex justify-between p-1.5 rounded bg-black/5">
                    <span>
                      <strong className={jl.entry_type === 'DEBIT' ? 'text-rose-600' : 'text-emerald-600'}>
                        {jl.entry_type}
                      </strong>{' '}
                      {jl.account_name}
                    </span>
                    <span className="font-mono tabular-nums">{formatMoney(jl.amount, jl.currency)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--dp-border)]">
              <button
                onClick={() =>
                  downloadPdf(
                    selectedDetail.transaction.transaction_id,
                    selectedDetail.transaction.reference_no,
                  )
                }
                className="w-full py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <FileText className="w-4 h-4" /> Download PDF Receipt
              </button>

              {selectedDetail.transaction.status === 'SUCCESSFUL' && (
                <div className="space-y-2 pt-1">
                  <input
                    placeholder="Reason for refund or dispute..."
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => requestRefund(selectedDetail.transaction.transaction_id)}
                      className="py-2 rounded-lg border border-[var(--dp-border)] text-xs font-semibold"
                    >
                      Request Refund
                    </button>
                    <button
                      onClick={() => openDispute(selectedDetail.transaction.transaction_id)}
                      className="py-2 rounded-lg border border-amber-400 text-amber-700 text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" /> Dispute
                    </button>
                  </div>
                </div>
              )}
              {feedback && <p className="text-xs text-emerald-600 font-semibold">{feedback}</p>}
            </div>
          </div>
        </div>
      )}
    </MobileShell>
  );
}
