'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Building2 } from 'lucide-react';
import { parseAmountToMinorUnits } from '@deropay/shared';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function BankTransferPage() {
  const { formatMoney, refreshProfile } = useApp();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [pin, setPin] = useState('');
  const [feePreview, setFeePreview] = useState<{ feeMinor: string; totalDebitMinor: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    apiFetch<{ items: any[] }>('/bank-accounts')
      .then((res) => {
        setAccounts(res.items || []);
        if (res.items?.[0]) setSelectedAccountId(res.items[0].account_id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!amount || Number(amount) <= 0) return setFeePreview(null);
    try {
      const minor = parseAmountToMinorUnits(amount);
      apiFetch<{ feeMinor: string; totalDebitMinor: string }>(
        `/transactions/fee-preview?txnType=BANK_TRANSFER&amountMinor=${minor.toString()}`,
      )
        .then(setFeePreview)
        .catch(() => setFeePreview(null));
    } catch {
      setFeePreview(null);
    }
  }, [amount]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData & { externalReference?: string }>(
        `/bank-accounts/${selectedAccountId}/transfer`,
        {
          method: 'POST',
          idempotencyKey: makeIdempotencyKey('bnk'),
          body: JSON.stringify({ amount, pin, note: note || undefined }),
        },
      );
      setReceipt({ ...res, extraLabel: res.externalReference || 'Sandbox Bank Rail' });
      setAmount('');
      setPin('');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message || 'Bank transfer failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Bank Transfer" showBack>
      <div className="space-y-4">
        {accounts.length === 0 ? (
          <div className="dp-card p-5 text-center space-y-3">
            <p className="text-xs text-[var(--dp-muted)]">
              You need a verified linked bank account to transfer funds.
            </p>
            <Link
              href="/app/actions/add-money"
              className="inline-block px-4 py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold"
            >
              Link Bank Account
            </Link>
          </div>
        ) : (
          <form onSubmit={handleTransfer} className="dp-card p-4 space-y-3.5">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                Destination Linked Bank Account
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
              >
                {accounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.bank_name} • {a.account_number}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                Transfer Amount (BDT)
              </label>
              <input
                type="number"
                step="0.01"
                min="100"
                required
                placeholder="1000.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
              />
            </div>

            {feePreview && (
              <div className="p-3 rounded-xl bg-[var(--dp-primary-soft)] text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Transfer Fee</span>
                  <span className="font-bold tabular-nums">{formatMoney(feePreview.feeMinor)}</span>
                </div>
                <div className="flex justify-between font-bold text-[var(--dp-primary)]">
                  <span>Total Debit</span>
                  <span className="tabular-nums">{formatMoney(feePreview.totalDebitMinor)}</span>
                </div>
              </div>
            )}

            <input
              placeholder="Transfer note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <input
              type="password"
              required
              maxLength={5}
              pattern="\d{5}"
              placeholder="5-Digit PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#E2136E] text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <Building2 className="w-4 h-4" />
              {loading ? 'Processing...' : 'Confirm Bank Transfer'}
            </button>
          </form>
        )}
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
