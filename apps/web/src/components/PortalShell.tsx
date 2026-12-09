'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  HeadphonesIcon,
  LogOut,
  Moon,
  ShieldCheck,
  Smartphone,
  Store,
  Sun,
  UserCheck,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

export function PortalShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { profile, loading, theme, toggleTheme, locale, setLocale, logout } = useApp();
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
          <p className="text-sm text-[var(--dp-muted)]">Loading DeroPay Console...</p>
        </div>
      </div>
    );
  }

  const navLinks = [
    { href: '/app', label: 'Customer App', icon: Smartphone },
    { href: '/merchant', label: 'Merchant Console', icon: Store },
    { href: '/agent', label: 'Agent Console', icon: UserCheck },
    { href: '/admin', label: 'Super Admin', icon: ShieldCheck },
    { href: '/support', label: 'Support Desk', icon: HeadphonesIcon },
  ];

  const handleLogout = async () => {
    await logout();
    router.push('/auth/login');
  };

  return (
    <div className="min-h-screen bg-[var(--dp-bg)] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[var(--dp-surface)] border-b lg:border-b-0 lg:border-r border-[var(--dp-border)] flex flex-col justify-between shrink-0">
        <div className="p-4 space-y-5">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/brand/deropay-logo.svg" alt="DeroPay" className="h-9 w-auto" />
          </Link>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                    active
                      ? 'bg-[#E2136E] text-white shadow-sm'
                      : 'text-[var(--dp-muted)] hover:bg-[var(--dp-primary-soft)] hover:text-[var(--dp-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-[var(--dp-border)] space-y-3 text-xs">
          <div>
            <div className="font-bold truncate">{profile.user.full_name}</div>
            <div className="text-[11px] text-[var(--dp-muted)]">{profile.user.phone_number}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full py-2 rounded-xl border border-red-300 text-red-600 font-semibold flex items-center justify-center gap-1.5 hover:bg-red-50"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="dp-gradient text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">{title}</h1>
            <p className="text-xs text-white/80">{subtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setLocale(locale === 'en' ? 'bn' : 'en')}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold"
            >
              {locale === 'en' ? 'বাং' : 'EN'}
            </button>
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-white/15 hover:bg-white/25"
              title="Toggle Theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
