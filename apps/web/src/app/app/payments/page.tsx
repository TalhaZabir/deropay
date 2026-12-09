'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  HandCoins,
  QrCode,
  Receipt,
  Send,
  Smartphone,
  Store,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { apiFetch } from '@/lib/api';

export default function PaymentsHubPage() {
  const [beneficiaries, setBeneficiaries] = useState<any[]>([]);
  const [nickname, setNickname] = useState('');
  const [targetPhone, setTargetPhone] = useState('');
  const [err, setErr] = useState('');

  const loadBeneficiaries = () => {
    apiFetch<{ items: any[] }>('/beneficiaries')
      .then((res) => setBeneficiaries(res.items || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadBeneficiaries();
  }, []);

  const addBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/beneficiaries', {
        method: 'POST',
        body: JSON.stringify({ beneficiaryType: 'WALLET', nickname, targetPhone }),
      });
      setNickname('');
      setTargetPhone('');
      loadBeneficiaries();
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const removeBeneficiary = async (id: string) => {
    await apiFetch(`/beneficiaries/${id}`, { method: 'DELETE' });
    loadBeneficiaries();
  };

  const links = [
    { href: '/app/actions/send-money', title: 'Send Money', sub: 'P2P instant transfer', icon: Send },
    { href: '/app/actions/merchant-pay', title: 'Merchant Pay', sub: 'Pay stores & online', icon: Store },
    { href: '/app/actions/scan-qr', title: 'QR Pay & Receive', sub: 'HMAC-signed QR codes', icon: QrCode },
    { href: '/app/actions/recharge', title: 'Mobile Recharge', sub: 'GP, Robi, BL, Airtel, TT', icon: Smartphone },
    { href: '/app/actions/bills', title: 'Utility Bills', sub: 'Electricity, Gas, Water, Net', icon: Receipt },
    { href: '/app/actions/bank-transfer', title: 'Bank Transfer', sub: 'Send to linked bank', icon: Building2 },
    { href: '/app/actions/request-money', title: 'Request Money', sub: 'Send & approve requests', icon: HandCoins },
  ];

  return (
    <MobileShell title="Payments Hub">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {links.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="dp-card p-3.5 hover:border-[#E2136E] flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold">{item.title}</div>
                  <div className="text-[10px] text-[var(--dp-muted)]">{item.sub}</div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Saved Beneficiaries */}
        <section className="dp-card p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dp-muted)]">
            Saved Beneficiaries
          </h2>
          {err && <p className="text-xs text-red-600">{err}</p>}
          <form onSubmit={addBeneficiary} className="grid grid-cols-5 gap-2">
            <input
              required
              placeholder="Nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="col-span-2 px-2.5 py-2 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <input
              required
              placeholder="017XXXXXXXX"
              value={targetPhone}
              onChange={(e) => setTargetPhone(e.target.value)}
              className="col-span-2 px-2.5 py-2 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <button className="rounded-lg bg-[#E2136E] text-white flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </button>
          </form>

          <div className="divide-y divide-[var(--dp-border)]">
            {beneficiaries.map((b) => (
              <div key={b.beneficiary_id} className="py-2 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{b.nickname}</div>
                  <div className="text-[11px] text-[var(--dp-muted)]">
                    {b.target_phone} {b.target_user_name ? `• ${b.target_user_name}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/app/actions/send-money?phone=${encodeURIComponent(b.target_phone || '')}`}
                    className="px-2.5 py-1 rounded-lg bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] font-semibold"
                  >
                    Send
                  </Link>
                  <button
                    onClick={() => removeBeneficiary(b.beneficiary_id)}
                    className="p-1 text-red-500 hover:bg-red-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </MobileShell>
  );
}
