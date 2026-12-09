'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Search, Send } from 'lucide-react';
import { parseAmountToMinorUnits } from '@deropay/shared';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function SendMoneyPage() {
  const { formatMoney, refreshProfile } = useApp();
  const [targetInput, setTargetInput] = useState('');
  const [mode, setMode] = useState<'PHONE' | 'WALLET'>('PHONE');
  const [recipient, setRecipient] = useState<any>(null);
  const [beneficiaries, setBeneficiaries] = useState<any[]>([]);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [pin, setPin] = useState('');
  const [feePreview, setFeePreview] = useState<{ feeMinor: string; totalDebitMinor: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get('phone');
    if (p) setTargetInput(p);

    apiFetch<{ items: any[] }>('/beneficiaries')
      .then((res) => setBeneficiaries(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!amount || Number(amount) <= 0) {
      setFeePreview(null);
      return;
    }
    try {
      const minor = parseAmountToMinorUnits(amount);
      apiFetch<{ feeMinor: string; totalDebitMinor: string }>(
        `/transactions/fee-preview?txnType=SEND_MONEY&amountMinor=${minor.toString()}`,
      )
        .then(setFeePreview)
        .catch(() => setFeePreview(null));
    } catch {
      setFeePreview(null);
    }
  }, [amount]);

  const lookupRecipient = async () => {
    setError('');
    setRecipient(null);
    try {
      const qs =
        mode === 'PHONE'
          ? `phone=${encodeURIComponent(targetInput)}`
          : `walletId=${encodeURIComponent(targetInput)}`;
      const res = await apiFetch(`/users/lookup?${qs}`);
      setRecipient(res);
    } catch (e: any) {
      setError(e.message || 'Recipient not found');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload =
        mode === 'PHONE'
          ? { recipientPhone: targetInput, amount, pin, note: note || undefined }
          : { recipientWalletId: targetInput, amount, pin, note: note || undefined };
      const res = await apiFetch<ReceiptData>('/transfers/send-money', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('send'),
        body: JSON.stringify(payload),
      });
      setReceipt({ ...res, extraLabel: recipient?.full_name || targetInput });
      setAmount('');
      setPin('');
      setNote('');
      await refreshProfile();
    } catch (e: any) {
      setError(e.message || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Send Money" showBack>
      <div className="space-y-4">
        {beneficiaries.length > 0 && (
          <div className="dp-card p-3 space-y-2">
            <div className="text-[11px] font-bold uppercase text-[var(--dp-muted)]">
              Saved Beneficiaries
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {beneficiaries.map((b) => (
                <button
                  key={b.beneficiary_id}
                  type="button"
                  onClick={() => {
                    setMode('PHONE');
                    setTargetInput(b.target_phone || '');
                  }}
                  className="shrink-0 px-3 py-1.5 rounded-full bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] text-xs font-semibold"
                >
                  {b.nickname} ({b.target_phone})
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="dp-card p-4 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2">
            {(['PHONE', 'WALLET'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setRecipient(null);
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
                  mode === m
                    ? 'bg-[#E2136E] text-white border-[#E2136E]'
                    : 'border-[var(--dp-border)] text-[var(--dp-muted)]'
                }`}
              >
                {m === 'PHONE' ? 'Mobile Number' : 'Wallet ID'}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              {mode === 'PHONE' ? 'Recipient Phone (+880)' : 'Recipient Wallet UUID'}
            </label>
            <div className="flex gap-2">
              <input
                required
                placeholder={mode === 'PHONE' ? '01711000002' : 'Wallet UUID'}
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                className="flex-1 px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
              />
              <button
                type="button"
                onClick={lookupRecipient}
                className="px-3 rounded-xl border border-[#E2136E] text-[#E2136E] text-xs font-bold flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" /> Verify
              </button>
            </div>
          </div>

          {recipient && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <div>
                <div className="font-bold">{recipient.full_name}</div>
                <div>{recipient.phone_number} • {recipient.kyc_tier} Tier</div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Amount (BDT)
            </label>
            <input
              type="number"
              step="0.01"
              min="10"
              required
              placeholder="500.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
            />
          </div>

          {feePreview && (
            <div className="p-3 rounded-xl bg-[var(--dp-primary-soft)] text-xs space-y-1">
              <div className="flex justify-between">
                <span>Transaction Fee</span>
                <span className="font-bold tabular-nums">{formatMoney(feePreview.feeMinor)}</span>
              </div>
              <div className="flex justify-between font-bold text-[var(--dp-primary)]">
                <span>Total Debit</span>
                <span className="tabular-nums">{formatMoney(feePreview.totalDebitMinor)}</span>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Note (Optional)
            </label>
            <input
              placeholder="Reference note..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              5-Digit Transaction PIN
            </label>
            <input
              type="password"
              required
              maxLength={5}
              pattern="\d{5}"
              placeholder="•••••"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono tracking-widest"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {loading ? 'Processing...' : 'Confirm Send Money'}
          </button>
        </form>
      </div>

      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
