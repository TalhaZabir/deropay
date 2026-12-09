'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Banknote } from 'lucide-react';
import { parseAmountToMinorUnits } from '@deropay/shared';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function CashOutPage() {
  const { formatMoney, refreshProfile } = useApp();
  const [agents, setAgents] = useState<any[]>([]);
  const [agentCode, setAgentCode] = useState('');
  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');
  const [feePreview, setFeePreview] = useState<{ feeMinor: string; totalDebitMinor: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    apiFetch<{ items: any[] }>('/agents/nearby')
      .then((res) => {
        setAgents(res.items || []);
        if (res.items?.[0]) setAgentCode(res.items[0].agent_code);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!amount || Number(amount) <= 0) return setFeePreview(null);
    try {
      const minor = parseAmountToMinorUnits(amount);
      apiFetch<{ feeMinor: string; totalDebitMinor: string }>(
        `/transactions/fee-preview?txnType=CASH_OUT&amountMinor=${minor.toString()}`,
      )
        .then(setFeePreview)
        .catch(() => setFeePreview(null));
    } catch {
      setFeePreview(null);
    }
  }, [amount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData>('/cash-out', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('cashout'),
        body: JSON.stringify({ agentCode, amount, pin }),
      });
      setReceipt({ ...res, extraLabel: `Agent ${agentCode}` });
      setAmount('');
      setPin('');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message || 'Cash out failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Cash Out" showBack>
      <div className="space-y-4">
        <form onSubmit={handleSubmit} className="dp-card p-4 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          )}

          {agents.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                Select Nearby Agent
              </label>
              <select
                value={agentCode}
                onChange={(e) => setAgentCode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-sm"
              >
                {agents.map((a) => (
                  <option key={a.agent_id} value={a.agent_code}>
                    {a.agent_code} — {a.agent_name} ({a.location})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Agent Code
            </label>
            <input
              required
              placeholder="AGT-300400"
              value={agentCode}
              onChange={(e) => setAgentCode(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono uppercase"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Withdrawal Amount (BDT)
            </label>
            <input
              type="number"
              step="0.01"
              min="50"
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
                <span>Cash-Out Fee (1.85%)</span>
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
              5-Digit Transaction PIN
            </label>
            <input
              type="password"
              required
              maxLength={5}
              pattern="\d{5}"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono tracking-widest"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Banknote className="w-4 h-4" />
            {loading ? 'Processing...' : 'Confirm Cash Out'}
          </button>
        </form>
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
