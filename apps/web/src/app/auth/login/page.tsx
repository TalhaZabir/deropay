'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Lock, Phone } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { apiFetch, getDeviceFingerprint, setStoredTokens } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Customer (Nusrat)', phone: '01711000001', redirect: '/app' },
  { label: 'Customer 2 (Tanvir)', phone: '01711000002', redirect: '/app' },
  { label: 'Merchant (Desh Mart)', phone: '01811000003', redirect: '/merchant' },
  { label: 'Agent (Karim Telecom)', phone: '01911000004', redirect: '/agent' },
  { label: 'Super Admin', phone: '01611000005', redirect: '/admin' },
  { label: 'Support Agent', phone: '01511000006', redirect: '/support' },
];

export default function LoginPage() {
  const { refreshProfile } = useApp();
  const router = useRouter();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const doLogin = async (phone: string, pass: string, redirectPath = '/app') => {
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          phoneNumber: phone,
          password: pass,
          deviceFingerprint: getDeviceFingerprint(),
          deviceName: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'Web Browser',
          platform: 'WEB',
        }),
      });
      setStoredTokens(res.accessToken, res.refreshToken);
      await refreshProfile();
      router.push(redirectPath);
    } catch (e: any) {
      setError(e.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doLogin(phoneNumber, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--dp-bg)]">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-block">
            <img src="/brand/deropay-logo.svg" alt="DeroPay" className="h-12 mx-auto" />
          </Link>
          <p className="text-sm text-[var(--dp-muted)]">Sign in to your DeroPay account</p>
        </div>

        <form onSubmit={handleSubmit} className="dp-card p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-600 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Bangladesh Mobile Number (+880)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 absolute left-3 top-3 text-[var(--dp-muted)]" />
              <input
                type="tel"
                required
                placeholder="01711000001"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm focus:outline-none focus:border-[#E2136E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-3 text-[var(--dp-muted)]" />
              <input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm focus:outline-none focus:border-[#E2136E]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <Link href="/auth/forgot-password" className="text-[#E2136E] font-semibold hover:underline">
              Forgot Password?
            </Link>
            <Link href="/auth/register" className="text-[#E2136E] font-semibold hover:underline">
              New User? Register
            </Link>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {/* Development Quick Demo Switcher */}
        {(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true') && (
          <div className="dp-card p-4 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--dp-muted)]">
              Development Demo Accounts (Password: DeroPay@2026! • PIN: 12345)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((d) => (
                <button
                  key={d.phone}
                  type="button"
                  disabled={submitting}
                  onClick={() => doLogin(d.phone, 'DeroPay@2026!', d.redirect)}
                  className="text-left px-3 py-2 rounded-lg border border-[var(--dp-border)] hover:border-[#E2136E] hover:bg-[var(--dp-primary-soft)] text-xs font-medium"
                >
                  <div className="font-semibold">{d.label}</div>
                  <div className="text-[10px] text-[var(--dp-muted)]">{d.phone}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
