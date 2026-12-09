'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Bookmark, CalendarClock, Receipt } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

const CATEGORIES = ['ALL', 'ELECTRICITY', 'GAS', 'WATER', 'INTERNET', 'EDUCATION', 'TV', 'OTHER'];

export default function PayBillsPage() {
  const { formatMoney, refreshProfile } = useApp();
  const [category, setCategory] = useState('ALL');
  const [billers, setBillers] = useState<any[]>([]);
  const [savedBills, setSavedBills] = useState<any[]>([]);
  const [billerCode, setBillerCode] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [amount, setAmount] = useState('');
  const [billingPeriod, setBillingPeriod] = useState('');
  const [pin, setPin] = useState('');
  const [saveNickname, setSaveNickname] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const loadData = async () => {
    const [bRes, sRes] = await Promise.all([
      apiFetch<{ items: any[] }>('/bills/billers'),
      apiFetch<{ items: any[] }>('/bills/saved'),
    ]);
    setBillers(bRes.items || []);
    setSavedBills(sRes.items || []);
    if (bRes.items?.[0] && !billerCode) setBillerCode(bRes.items[0].biller_code);
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const filteredBillers =
    category === 'ALL' ? billers : billers.filter((b) => b.category === category);

  const selectedBiller = billers.find((b) => b.biller_code === billerCode);

  const fetchBillAmount = async () => {
    setError('');
    setInfo('');
    try {
      const res = await apiFetch(
        `/bills/fetch?billerCode=${encodeURIComponent(billerCode)}&consumerAccountNo=${encodeURIComponent(accountNo)}`,
      );
      setAmount(String(Number(res.billAmountMinor) / 100));
      setBillingPeriod(res.billingPeriod);
      setInfo(`Fetched bill for ${res.billingPeriod} (Due: ${res.dueDate}, Sandbox Mock)`);
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const saveAccount = async () => {
    if (!selectedBiller || !accountNo) return;
    await apiFetch('/bills/saved', {
      method: 'POST',
      body: JSON.stringify({
        billerId: selectedBiller.biller_id,
        consumerAccountNo: accountNo,
        nickname: saveNickname || selectedBiller.biller_code,
      }),
    });
    setInfo('Bill account saved!');
    loadData();
  };

  const scheduleMonthly = async () => {
    if (!selectedBiller || !accountNo || !amount) return;
    await apiFetch('/bills/recurring', {
      method: 'POST',
      body: JSON.stringify({
        billerId: selectedBiller.biller_id,
        consumerAccountNo: accountNo,
        amount,
        frequency: 'MONTHLY',
      }),
    });
    setInfo('Monthly scheduled bill payment created!');
  };

  const handlePayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData & { providerReceiptNo?: string }>('/bills/pay', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('bill'),
        body: JSON.stringify({
          billerCode,
          consumerAccountNo: accountNo,
          billingPeriod: billingPeriod || undefined,
          amount,
          pin,
        }),
      });
      setReceipt({ ...res, extraLabel: `${billerCode} • ${accountNo}` });
      setPin('');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message || 'Bill payment failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Pay Utility Bills" showBack>
      <div className="space-y-4">
        {/* Category Chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${
                category === cat
                  ? 'bg-[#E2136E] text-white'
                  : 'dp-card text-[var(--dp-muted)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {savedBills.length > 0 && (
          <div className="dp-card p-3 space-y-1.5">
            <div className="text-[11px] font-bold text-[var(--dp-muted)]">Saved Bill Accounts</div>
            <div className="flex gap-2 overflow-x-auto">
              {savedBills.map((sb) => (
                <button
                  key={sb.saved_bill_id}
                  onClick={() => {
                    setBillerCode(sb.biller_code);
                    setAccountNo(sb.consumer_account_no);
                  }}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] text-xs font-semibold"
                >
                  {sb.nickname || sb.biller_code}: {sb.consumer_account_no}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handlePayBill} className="dp-card p-4 space-y-3.5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs">{info}</div>
          )}

          <select
            value={billerCode}
            onChange={(e) => setBillerCode(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
          >
            {filteredBillers.map((b) => (
              <option key={b.biller_id} value={b.biller_code}>
                [{b.category}] {b.biller_name} (Fee: {formatMoney(b.fee_fixed)})
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <input
              required
              placeholder="Consumer / Meter Account No"
              value={accountNo}
              onChange={(e) => setAccountNo(e.target.value)}
              className="flex-1 px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
            />
            {selectedBiller?.supports_bill_fetch && (
              <button
                type="button"
                onClick={fetchBillAmount}
                className="px-3 rounded-xl border border-[#E2136E] text-[#E2136E] text-xs font-bold"
              >
                Fetch Bill
              </button>
            )}
          </div>

          <input
            type="number"
            step="0.01"
            min="10"
            required
            placeholder="Bill Amount (BDT)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
          />

          <div className="flex gap-2">
            <input
              placeholder="Nickname to save"
              value={saveNickname}
              onChange={(e) => setSaveNickname(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <button
              type="button"
              onClick={saveAccount}
              className="px-3 py-1.5 rounded-lg border border-[var(--dp-border)] text-xs font-semibold flex items-center gap-1"
            >
              <Bookmark className="w-3.5 h-3.5" /> Save
            </button>
            <button
              type="button"
              onClick={scheduleMonthly}
              className="px-3 py-1.5 rounded-lg border border-[var(--dp-border)] text-xs font-semibold flex items-center gap-1"
            >
              <CalendarClock className="w-3.5 h-3.5" /> Auto-Pay
            </button>
          </div>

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
            <Receipt className="w-4 h-4" />
            {loading ? 'Processing...' : 'Pay Bill'}
          </button>
        </form>
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
