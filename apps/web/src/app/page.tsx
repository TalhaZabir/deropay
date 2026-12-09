'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  HeadphonesIcon,
  ShieldCheck,
  Smartphone,
  Store,
  UserCheck,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

export default function LandingPage() {
  const { profile, theme, toggleTheme } = useApp();

  const portals = [
    {
      href: '/app',
      title: 'Customer Mobile App',
      desc: 'Send money, Cash-In/Out, QR scan, Mobile Recharge, Bill Pay, Bank Transfer & Request Money.',
      icon: Smartphone,
      badge: 'Mobile-First PWA',
    },
    {
      href: '/merchant',
      title: 'Merchant Dashboard',
      desc: 'Static & dynamic QR generation, sales analytics, refund approval, staff access & settlements.',
      icon: Store,
      badge: 'Business Portal',
    },
    {
      href: '/agent',
      title: 'Agent Dashboard',
      desc: 'Process Cash-In / Cash-Out, monitor available liquidity, daily limits & earned commissions.',
      icon: UserCheck,
      badge: 'Agent Network',
    },
    {
      href: '/admin',
      title: 'Super Admin Console',
      desc: 'KYC approvals, user/wallet freezes, ledger reconciliation, fees, fraud rules & audit logs.',
      icon: ShieldCheck,
      badge: 'Governance',
    },
    {
      href: '/support',
      title: 'Support & Disputes Desk',
      desc: 'Restricted support desk for customer tickets, transaction disputes & resolution tracking.',
      icon: HeadphonesIcon,
      badge: 'Customer Care',
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--dp-bg)]">
      {/* Top Navbar */}
      <header className="border-b border-[var(--dp-border)] bg-[var(--dp-surface)]">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/brand/deropay-logo.svg" alt="DeroPay" className="h-10 w-auto" />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={toggleTheme}
              className="px-3 py-1.5 rounded-lg border border-[var(--dp-border)] text-xs font-medium hover:bg-black/5"
            >
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </button>
            {profile ? (
              <Link
                href="/app"
                className="px-4 py-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white text-sm font-semibold"
              >
                Open Wallet ({profile.user.full_name.split(' ')[0]})
              </Link>
            ) : (
              <div className="flex gap-2">
                <Link
                  href="/auth/login"
                  className="px-4 py-2 rounded-xl border border-[#E2136E] text-[#E2136E] text-sm font-semibold hover:bg-[#FDF2F6]"
                >
                  Sign In
                </Link>
                <Link
                  href="/auth/register"
                  className="px-4 py-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white text-sm font-semibold"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="dp-gradient text-white py-14 px-6">
        <div className="max-w-6xl mx-auto grid md:grid-cols-2 gap-8 items-center">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold">
              <Building2 className="w-3.5 h-3.5" />
              Bangladesh MFS • BDT (৳) • Double-Entry Ledger
            </span>
            <h1 className="text-4xl font-extrabold tracking-tight leading-tight">
              Modern Digital Banking & Mobile Financial Ecosystem
            </h1>
            <p className="text-white/85 text-base max-w-xl">
              Built on an ACID double-entry accounting ledger with HMAC-signed QR payments, instant
              P2P transfers, agent cash-in/out, merchant settlements, and full regulatory governance.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/app"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white text-[#E2136E] font-bold text-sm shadow hover:bg-rose-50"
              >
                Launch Customer App <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/auth/login"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-sm"
              >
                Sign In with Demo Accounts
              </Link>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-md rounded-2xl p-6 border border-white/20 space-y-3">
            <div className="text-xs uppercase tracking-wider font-semibold text-white/80">
              Platform Architecture Highlights
            </div>
            <ul className="space-y-2 text-sm text-white/95">
              <li>• Integer Minor-Unit (`paisa`) Double-Entry Ledger (Zero Floating Point)</li>
              <li>• Deterministic Ordered `FOR UPDATE` Row Locking + Idempotency Keys</li>
              <li>• Refresh Token Rotation + Family Reuse Revocation + 5-Try PIN Lockout</li>
              <li>• Sandbox Bank, Telco & Biller Adapters cleanly decoupled from Core Engine</li>
              <li>• English (`EN`) & Bangla (`বাং`) + Light & Dark Themes</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Portal Grid */}
      <section className="max-w-6xl mx-auto px-6 py-12">
        <h2 className="text-xl font-bold mb-6">Select DeroPay Ecosystem Portal</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {portals.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.href}
                href={p.href}
                className="dp-card p-6 hover:border-[#E2136E] transition-all group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-11 h-11 rounded-xl bg-[var(--dp-primary-soft)] text-[var(--dp-primary)] flex items-center justify-center">
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--dp-primary-soft)] text-[var(--dp-primary)]">
                      {p.badge}
                    </span>
                  </div>
                  <h3 className="font-bold text-lg group-hover:text-[var(--dp-primary)] transition-colors">
                    {p.title}
                  </h3>
                  <p className="text-sm text-[var(--dp-muted)] mt-1.5">{p.desc}</p>
                </div>
                <div className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-[var(--dp-primary)]">
                  Open Portal <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
