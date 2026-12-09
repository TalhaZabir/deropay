'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { apiFetch, getDeviceFingerprint, setStoredTokens } from '@/lib/api';

export default function RegisterPage() {
  const { refreshProfile } = useApp();
  const router = useRouter();

  const [step, setStep] = useState<1 | 2>(1);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [otp, setOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/register/request-otp', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ phoneNumber, purpose: 'REGISTER' }),
      });
      if (res.devOtpPreview) {
        setDevOtpHint(res.devOtpPreview);
        setOtp(res.devOtpPreview);
      }
      setStep(2);
    } catch (e: any) {
      setError(e.message || 'Failed to request OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/register/verify', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          phoneNumber,
          otp,
          fullName,
          email: email || undefined,
          dateOfBirth: dateOfBirth || undefined,
          password,
          pin,
          deviceFingerprint: getDeviceFingerprint(),
          deviceName: 'DeroPay Web App',
          platform: 'WEB',
        }),
      });
      setStoredTokens(res.accessToken, res.refreshToken);
      await refreshProfile();
      router.push('/app');
    } catch (e: any) {
      setError(e.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--dp-bg)]">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-1">
          <Link href="/">
            <img src="/brand/deropay-logo.svg" alt="DeroPay" className="h-11 mx-auto" />
          </Link>
          <p className="text-sm text-[var(--dp-muted)]">
            {step === 1 ? 'Step 1: Verify your +880 Mobile Number' : 'Step 2: Set Profile, Password & 5-Digit PIN'}
          </p>
        </div>

        <div className="dp-card p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {devOtpHint && step === 2 && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Dev OTP Preview: <strong className="font-mono">{devOtpHint}</strong></span>
            </div>
          )}

          {step === 1 ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                  Mobile Number (+880)
                </label>
                <input
                  type="tel"
                  required
                  placeholder="017XXXXXXXX"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm"
              >
                {loading ? 'Sending OTP...' : 'Send 6-Digit OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleCompleteRegister} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">6-Digit OTP</label>
                <input
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">Full Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--dp-muted)] mb-1">
                  5-Digit Transaction PIN
                </label>
                <input
                  type="password"
                  required
                  maxLength={5}
                  pattern="\d{5}"
                  placeholder="e.g. 12345"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm"
              >
                {loading ? 'Creating Wallet...' : 'Create DeroPay Account'}
              </button>
            </form>
          )}

          <div className="text-center text-xs text-[var(--dp-muted)] pt-2">
            Already registered?{' '}
            <Link href="/auth/login" className="text-[#E2136E] font-semibold hover:underline">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
