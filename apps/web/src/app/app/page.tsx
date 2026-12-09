'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  Download,
  Eye,
  EyeOff,
  HandCoins,
  Landmark,
  QrCode,
  Receipt,
  Send,
  Smartphone,
  Store,
} from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

interface WalletSummary {
  wallets: Array<{ wallet_id: string; balance: string; currency: string; status: string }>;
  summary: {
    totalIncoming: string;
    totalOutgoing: string;
    monthlyIncome: string;
    monthlySpending: string;
  };
}

export default function CustomerHomePage() {
  const { profile, t, formatMoney } = useApp();
  const [showBalance, setShowBalance] = useState(true);
  const [walletData, setWalletData] = useState<WalletSummary | null>(null);
  const [recentTxns, setRecentTxns] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<{ spendingByCategory: any[]; dailyTrends: any[] }>({
    spendingByCategory: [],
    dailyTrends: [],
  });

  useEffect(() => {
    if (!profile) return;
    if (profile.preferences?.hide_balance_by_default) {
      setShowBalance(false);
    }
    Promise.all([
      apiFetch<WalletSummary>('/wallets'),
      apiFetch<{ items: any[] }>('/transactions?limit=5'),
      apiFetch<{ spendingByCategory: any[]; dailyTrends: any[] }>('/analytics/customer'),
    ])
      .then(([w, tx, an]) => {
        setWalletData(w);
        setRecentTxns(tx.items || []);
        setAnalytics(an);
      })
      .catch(() => {});
  }, [profile]);

  const bdtWallet = walletData?.wallets?.find((w) => w.currency === 'BDT') || profile?.wallets?.[0];

  const quickActions = [
    { href: '/app/actions/send-money', label: t('sendMoney'), icon: Send },
    { href: '/app/actions/cash-in', label: t('cashIn'), icon: Download },
    { href: '/app/actions/cash-out', label: t('cashOut'), icon: Banknote },
    { href: '/app/actions/add-money', label: t('addMoney'), icon: Landmark },
    { href: '/app/actions/bank-transfer', label: t('bankTransfer'), icon: Building2 },
    { href: '/app/actions/merchant-pay', label: t('merchantPay'), icon: Store },
    { href: '/app/actions/scan-qr', label: t('scanQr'), icon: QrCode },
    { href: '/app/actions/recharge', label: t('mobileRecharge'), icon: Smartphone },
    { href: '/app/actions/bills', label: t('payBills'), icon: Receipt },
    { href: '/app/actions/request-money', label: t('requestMoney'), icon: HandCoins },
  ];

  const maxCategorySpend = Math.max(
    1,
    ...analytics.spendingByCategory.map((c) => Number(c.total_amount || 0)),
  );

  return (
    <MobileShell title="DeroPay Wallet">
      <div className="space-y-4">
        {/* Balance Card */}
        <section className="dp-card p-4 space-y-3 border-l-4 border-l-[#E2136E]">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-[var(--dp-muted)]">
                {t('availableBalance')} ({bdtWallet?.currency || 'BDT'})
              </div>
              <button
                onClick={() => setShowBalance((s) => !s)}
                className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[var(--dp-primary)] tabular-nums"
              >
                <span>
                  {showBalance
                    ? formatMoney(bdtWallet?.balance || '0', bdtWallet?.currency || 'BDT')
                    : '৳ ••••••'}
                </span>
                {showBalance ? (
                  <EyeOff className="w-4 h-4 text-[var(--dp-muted)]" />
                ) : (
                  <Eye className="w-4 h-4 text-[var(--dp-muted)]" />
                )}
              </button>
              {!showBalance && (
                <div className="text-[11px] text-[var(--dp-muted)]">{t('tapForBalance')}</div>
              )}
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                bdtWallet?.status === 'FROZEN'
                  ? 'bg-red-100 text-red-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {bdtWallet?.status || 'ACTIVE'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--dp-border)] text-xs">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <ArrowDownLeft className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[10px] text-[var(--dp-muted)]">{t('monthlyIncome')}</div>
                <div className="font-bold tabular-nums">
                  {formatMoney(walletData?.summary?.monthlyIncome || '0')}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-rose-500/10 text-[#E2136E] flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[10px] text-[var(--dp-muted)]">{t('monthlySpending')}</div>
                <div className="font-bold tabular-nums">
                  {formatMoney(walletData?.summary?.monthlySpending || '0')}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-[var(--dp-muted)]">
              {t('totalIncoming')}:{' '}
              <strong className="text-[var(--dp-text)] tabular-nums">
                {formatMoney(walletData?.summary?.totalIncoming || '0')}
              </strong>
            </div>
            <div className="text-[11px] text-[var(--dp-muted)]">
              {t('totalOutgoing')}:{' '}
              <strong className="text-[var(--dp-text)] tabular-nums">
                {formatMoney(walletData?.summary?.totalOutgoing || '0')}
              </strong>
            </div>
          </div>
        </section>

        {/* 10 Quick Action Shortcuts */}
        <section className="dp-card p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dp-muted)] mb-3">
            {t('quickActions')}
          </h2>
          <div className="grid grid-cols-5 gap-y-4 gap-x-2">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <Link
                  key={act.href}
                  href={act.href}
                  className="flex flex-col items-center gap-1.5 group text-center"
                >
                  <div className="w-11 h-11 rounded-2xl bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] flex items-center justify-center group-hover:bg-[#E2136E] group-hover:text-white transition-colors shadow-sm">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-semibold leading-tight">{act.label}</span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Spending Analytics */}
        <section className="dp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dp-muted)]">
              {t('spendingAnalytics')} (30d)
            </h2>
          </div>
          {analytics.spendingByCategory.length === 0 ? (
            <p className="text-xs text-[var(--dp-muted)]">
              No outbound spending recorded in the last 30 days yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.spendingByCategory.map((cat) => {
                const pct = Math.max(8, Math.round((Number(cat.total_amount) / maxCategorySpend) * 100));
                return (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">{cat.category.replace(/_/g, ' ')}</span>
                      <span className="font-bold tabular-nums">{formatMoney(cat.total_amount)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--dp-border)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#E2136E]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Transactions */}
        <section className="dp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dp-muted)]">
              {t('recentTransactions')}
            </h2>
            <Link href="/app/history" className="text-xs font-semibold text-[#E2136E]">
              {t('viewAll')} →
            </Link>
          </div>
          {recentTxns.length === 0 ? (
            <p className="text-xs text-[var(--dp-muted)]">No transactions yet.</p>
          ) : (
            <div className="divide-y divide-[var(--dp-border)]">
              {recentTxns.map((tx) => {
                const isCredit = tx.receiver_wallet_id === bdtWallet?.wallet_id;
                return (
                  <div key={tx.transaction_id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold">{tx.txn_type.replace(/_/g, ' ')}</div>
                      <div className="text-[11px] text-[var(--dp-muted)]">
                        {isCredit ? tx.sender_name || 'Incoming' : tx.receiver_name || tx.merchant_name || tx.note || tx.reference_no}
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
                      <div className="text-[10px] text-[var(--dp-muted)]">{tx.status}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </MobileShell>
  );
}
