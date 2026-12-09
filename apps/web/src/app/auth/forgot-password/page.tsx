'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [devHint, setDevHint] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const requestResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch('/auth/register/request-otp', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ phoneNumber, purpose: 'RESET_PASSWORD' }),
      });
      if (res.devOtpPreview) {
        setDevHint(res.devOtpPreview);
        setOtp(res.devOtpPreview);
      }
      setStep(2);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const resetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/auth/password/reset', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ phoneNumber, otp, newPassword }),
      });
      setMsg('Password updated! Redirecting to login...');
      setTimeout(() => router.push('/auth/login'), 1200);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--dp-bg)]">
      <div className="dp-card w-full max-w-md p-6 space-y-4">
        <h1 className="text-xl font-bold">Password Recovery</h1>
        {err && <p className="text-sm text-red-600">{err}</p>}
        {msg && <p className="text-sm text-emerald-600">{msg}</p>}
        {devHint && <p className="text-xs text-emerald-600">Dev OTP: {devHint}</p>}

        {step === 1 ? (
          <form onSubmit={requestResetOtp} className="space-y-3">
            <input
              type="tel"
              required
              placeholder="Registered +880 phone number"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
            />
            <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white font-bold text-sm">
              Send Recovery OTP
            </button>
          </form>
        ) : (
          <form onSubmit={resetPassword} className="space-y-3">
            <input
              required
              maxLength={6}
              placeholder="6-Digit OTP"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="New Password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
            />
            <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white font-bold text-sm">
              Reset Password
            </button>
          </form>
        )}

        <Link href="/auth/login" className="block text-center text-xs text-[#E2136E] font-semibold">
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
