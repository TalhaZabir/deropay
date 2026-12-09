'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Landmark, Plus } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function AddMoneyPage() {
  const { refreshProfile, profile } = useApp();
  const [banks, setBanks] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [bankId, setBankId] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState<'SAVINGS' | 'CURRENT'>('SAVINGS');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const loadData = async () => {
    const [bRes, aRes] = await Promise.all([
      apiFetch<{ items: any[] }>('/banks'),
      apiFetch<{ items: any[] }>('/bank-accounts'),
    ]);
    setBanks(bRes.items || []);
    setAccounts(aRes.items || []);
    if (bRes.items?.[0] && !bankId) setBankId(bRes.items[0].bank_id);
    if (aRes.items?.[0] && !selectedAccountId) setSelectedAccountId(aRes.items[0].account_id);
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const handleLinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await apiFetch('/bank-accounts', {
        method: 'POST',
        body: JSON.stringify({
          bankId,
          accountNumber,
          accountType,
          accountHolderName: profile?.user.full_name || 'Account Holder',
        }),
      });
      setAccountNumber('');
      setShowLinkForm(false);
      await loadData();
      setSelectedAccountId(created.account_id);
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const handleAddMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData & { isSandboxMock?: boolean; externalReference?: string }>(
        `/bank-accounts/${selectedAccountId}/add-money`,
        {
          method: 'POST',
          idempotencyKey: makeIdempotencyKey('addmoney'),
          body: JSON.stringify({ amount, pin }),
        },
      );
      setReceipt({
        ...res,
        extraLabel: `${res.isSandboxMock ? 'Sandbox Mock' : 'Bank'} • ${res.externalReference || ''}`,
      });
      setAmount('');
      setPin('');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message || 'Add money failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Add Money from Bank" showBack>
      <div className="space-y-4">
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs">
          <strong>Sandbox Adapter Mode:</strong> Bank deposits use the clearly labeled Development
          Bank Sandbox Adapter (`is_sandbox_mock = true`) until live BEFTN/NPSB bank credentials
          are configured.
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}

        <div className="dp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase text-[var(--dp-muted)]">
              Linked Bank Accounts
            </h2>
            <button
              type="button"
              onClick={() => setShowLinkForm((s) => !s)}
              className="text-xs font-bold text-[#E2136E] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Link Bank
            </button>
          </div>

          {showLinkForm && (
            <form onSubmit={handleLinkAccount} className="space-y-2.5 pt-2 border-t border-[var(--dp-border)]">
              <select
                value={bankId}
                onChange={(e) => setBankId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
              >
                {banks.map((b) => (
                  <option key={b.bank_id} value={b.bank_id}>
                    {b.bank_name} ({b.branch_name})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Account Number"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  className="col-span-2 px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
                <select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as 'SAVINGS' | 'CURRENT')}
                  className="px-2 py-2 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
                >
                  <option value="SAVINGS">Savings</option>
                  <option value="CURRENT">Current</option>
                </select>
              </div>
              <button className="w-full py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Verify & Link Account
              </button>
            </form>
          )}

          {accounts.length === 0 ? (
            <p className="text-xs text-[var(--dp-muted)]">
              No bank accounts linked yet. Click &ldquo;Link Bank&rdquo; above to add one.
            </p>
          ) : (
            <form onSubmit={handleAddMoney} className="space-y-3 pt-2">
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
              >
                {accounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.bank_name} • {a.account_number} ({a.account_type})
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min="50"
                required
                placeholder="Deposit Amount (BDT)"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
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
                <Landmark className="w-4 h-4" />
                {loading ? 'Processing...' : 'Add Money (Sandbox)'}
              </button>
            </form>
          )}
        </div>
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
