'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Clock,
  CreditCard,
  Home,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

export function MobileShell({
  children,
  title,
  showBack = false,
}: {
  children: React.ReactNode;
  title?: string;
  showBack?: boolean;
}) {
  const { profile, loading, locale, setLocale, theme, toggleTheme, unreadCount, t } = useApp();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !profile) {
      router.replace('/auth/login');
    }
  }, [loading, profile, router]);

  if (loading || !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--dp-bg)]">
        <div className="flex flex-col items-center gap-3">
          <img src="/brand/deropay-mark.svg" alt="DeroPay" className="w-12 h-12 animate-pulse" />
          <p className="text-sm text-[var(--dp-muted)]">Loading DeroPay...</p>
        </div>
      </div>
    );
  }

  const navItems = [
    { href: '/app', label: t('navHome'), icon: Home },
    { href: '/app/payments', label: t('navPayments'), icon: CreditCard },
    { href: '/app/history', label: t('navHistory'), icon: Clock },
    { href: '/app/notifications', label: t('navNotifications'), icon: Bell, badge: unreadCount },
    { href: '/app/profile', label: t('navProfile'), icon: User },
  ];

  return (
    <div className="min-h-screen bg-[var(--dp-bg)] flex justify-center">
      <div className="w-full max-w-[460px] min-h-screen bg-[var(--dp-bg)] flex flex-col relative shadow-2xl border-x border-[var(--dp-border)]">
        {/* Top Bar */}
        <header className="dp-gradient text-white px-4 pt-4 pb-4 rounded-b-3xl shadow-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {showBack ? (
                <button
                  onClick={() => router.back()}
                  className="px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 text-xs font-semibold"
                >
                  ← Back
                </button>
              ) : (
                <img src="/brand/deropay-mark.svg" alt="DeroPay" className="w-9 h-9 rounded-xl shadow" />
              )}
              <div>
                <div className="text-sm font-bold tracking-tight leading-tight">
                  {title || 'DeroPay'}
                </div>
                <div className="text-[11px] text-white/80">
                  {profile.user.full_name} • {profile.user.kyc_tier}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setLocale(locale === 'en' ? 'bn' : 'en')}
                className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold"
                title="Switch Language"
              >
                {locale === 'en' ? 'বাং' : 'EN'}
              </button>
              <button
                onClick={toggleTheme}
                className="p-1.5 rounded-full bg-white/15 hover:bg-white/25"
                title="Toggle Theme"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
              <Link
                href="/"
                className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold"
              >
                Portals
              </Link>
            </div>
          </div>
        </header>

        {/* Main Scroll Content */}
        <main className="flex-1 px-4 py-4 pb-24 overflow-y-auto">{children}</main>

        {/* Bottom Navigation */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] bg-[var(--dp-surface)] border-t border-[var(--dp-border)] px-2 py-2 flex items-center justify-around z-40">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/app'
                ? pathname === '/app'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl transition-colors ${
                  active
                    ? 'text-[var(--dp-primary)] font-semibold'
                    : 'text-[var(--dp-muted)] hover:text-[var(--dp-text)]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px]">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-0.5 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E2136E] text-white text-[10px] flex items-center justify-center font-bold">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
