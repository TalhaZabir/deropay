'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Smartphone } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function MobileRechargePage() {
  const { formatMoney, refreshProfile, locale } = useApp();
  const [operators, setOperators] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [operatorCode, setOperatorCode] = useState('GP');
  const [targetPhone, setTargetPhone] = useState('');
  const [connectionType, setConnectionType] = useState<'PREPAID' | 'POSTPAID'>('PREPAID');
  const [packageId, setPackageId] = useState('');
  const [amount, setAmount] = useState('');
  const [pin, setPin] = useState('');
  const [history, setHistory] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const loadAll = async () => {
    const [ops, hist] = await Promise.all([
      apiFetch<{ operators: any[]; packages: any[] }>('/recharges/operators'),
      apiFetch<{ items: any[] }>('/recharges/history'),
    ]);
    setOperators(ops.operators || []);
    setPackages(ops.packages || []);
    setHistory(hist.items || []);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const selectedOp = operators.find((o) => o.code === operatorCode);
  const opPackages = packages.filter((p) => p.operator_id === selectedOp?.operator_id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<ReceiptData & { providerTxnId?: string }>('/recharges', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('rch'),
        body: JSON.stringify({
          operatorCode,
          targetPhone,
          connectionType,
          packageId: packageId || undefined,
          amount: packageId ? undefined : amount,
          pin,
        }),
      });
      setReceipt({ ...res, extraLabel: `${operatorCode} • ${targetPhone}` });
      setPin('');
      await Promise.all([refreshProfile(), loadAll()]);
    } catch (ex: any) {
      setError(ex.message || 'Recharge failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MobileShell title="Mobile Recharge" showBack>
      <div className="space-y-4">
        <form onSubmit={handleSubmit} className="dp-card p-4 space-y-3.5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-5 gap-1.5">
            {operators.map((op) => (
              <button
                key={op.operator_id}
                type="button"
                onClick={() => {
                  setOperatorCode(op.code);
                  setPackageId('');
                }}
                className={`py-2 rounded-xl text-[11px] font-bold border ${
                  operatorCode === op.code
                    ? 'bg-[#E2136E] text-white border-[#E2136E]'
                    : 'border-[var(--dp-border)]'
                }`}
              >
                {op.code}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            {(['PREPAID', 'POSTPAID'] as const).map((ct) => (
              <button
                key={ct}
                type="button"
                onClick={() => setConnectionType(ct)}
                className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
                  connectionType === ct
                    ? 'bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] border-[#E2136E]'
                    : 'border-[var(--dp-border)] text-[var(--dp-muted)]'
                }`}
              >
                {ct}
              </button>
            ))}
          </div>

          <input
            type="tel"
            required
            placeholder="Mobile Number (017XXXXXXXX)"
            value={targetPhone}
            onChange={(e) => setTargetPhone(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
          />

          {opPackages.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--dp-muted)]">Available Packages</div>
              <div className="grid grid-cols-2 gap-2">
                {opPackages.map((pkg) => (
                  <button
                    key={pkg.package_id}
                    type="button"
                    onClick={() => {
                      setPackageId(pkg.package_id === packageId ? '' : pkg.package_id);
                      setAmount(String(Number(pkg.amount) / 100));
                    }}
                    className={`p-2.5 rounded-xl border text-left text-xs ${
                      packageId === pkg.package_id
                        ? 'border-[#E2136E] bg-[var(--dp-primary-soft)]'
                        : 'border-[var(--dp-border)]'
                    }`}
                  >
                    <div className="font-bold text-[var(--dp-primary)]">
                      {formatMoney(pkg.amount)}
                    </div>
                    <div className="text-[11px]">
                      {locale === 'bn' ? pkg.title_bn : pkg.title_en}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <input
            type="number"
            min="10"
            required
            placeholder="Recharge Amount (BDT)"
            value={amount}
            onChange={(e) => {
              setPackageId('');
              setAmount(e.target.value);
            }}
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
            <Smartphone className="w-4 h-4" />
            {loading ? 'Processing...' : 'Recharge Now'}
          </button>
        </form>

        {history.length > 0 && (
          <div className="dp-card p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase text-[var(--dp-muted)]">Recharge History</h3>
            <div className="divide-y divide-[var(--dp-border)] text-xs">
              {history.slice(0, 5).map((h) => (
                <div key={h.recharge_id} className="py-2 flex justify-between">
                  <div>
                    <div className="font-bold">{h.operator_name} • {h.target_phone}</div>
                    <div className="text-[10px] text-[var(--dp-muted)]">{h.reference_no}</div>
                  </div>
                  <div className="font-bold text-[#E2136E] tabular-nums">
                    {formatMoney(h.amount)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
