'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Store } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function MerchantPayPage() {
  const { refreshProfile } = useApp();
  const [merchants, setMerchants] = useState<any[]>([]);
  const [merchantCode, setMerchantCode] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    apiFetch<{ items: any[] }>('/merchants')
      .then((res) => {
        setMerchants(res.items || []);
        if (res.items?.[0]) setMerchantCode(res.items[0].merchant_code);
      })
      .catch(() => {});
  }, []);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData>('/payments/merchant', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('mrc'),
        body: JSON.stringify({ merchantCode, amount, pin, note: note || undefined }),
      });
      setReceipt({ ...res, extraLabel: `Merchant ${merchantCode}` });
      setAmount('');
      setPin('');
      setNote('');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message || 'Merchant payment failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Merchant Payment" showBack>
      <div className="space-y-4">
        <form onSubmit={handlePay} className="dp-card p-4 space-y-3.5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          )}

          {merchants.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                Verified Merchants
              </label>
              <select
                value={merchantCode}
                onChange={(e) => setMerchantCode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
              >
                {merchants.map((m) => (
                  <option key={m.merchant_id} value={m.merchant_code}>
                    {m.business_name} ({m.merchant_code}) — {m.category}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Merchant Code
            </label>
            <input
              required
              placeholder="MRC-100200"
              value={merchantCode}
              onChange={(e) => setMerchantCode(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono uppercase"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Payment Amount (BDT)
            </label>
            <input
              type="number"
              step="0.01"
              min="1"
              required
              placeholder="250.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
            />
          </div>

          <input
            placeholder="Order / Invoice Reference (optional)"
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
            <Store className="w-4 h-4" />
            {loading ? 'Processing...' : 'Pay Merchant'}
          </button>
        </form>
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
