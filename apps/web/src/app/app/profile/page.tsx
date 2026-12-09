'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  HelpCircle,
  KeyRound,
  LogOut,
  Plus,
  Shield,
  Smartphone,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

export default function ProfileSettingsPage() {
  const { profile, refreshProfile, logout, formatMoney, locale, setLocale, theme, toggleTheme } = useApp();
  const router = useRouter();

  const [tab, setTab] = useState<'ACCOUNT' | 'KYC' | 'SECURITY' | 'SUPPORT'>('ACCOUNT');
  const [kycApps, setKycApps] = useState<any[]>([]);
  const [sessionsData, setSessionsData] = useState<{ activeSessions: any[]; devices: any[]; recentActivity: any[] } | null>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [faqs, setFaqs] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Forms
  const [nidNumber, setNidNumber] = useState('');
  const [presentAddress, setPresentAddress] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [newCurrency, setNewCurrency] = useState('USD');

  const loadSectionData = async () => {
    const [k, s, t, f] = await Promise.all([
      apiFetch<{ applications: any[] }>('/kyc/status'),
      apiFetch<{ activeSessions: any[]; devices: any[]; recentActivity: any[] }>('/auth/sessions'),
      apiFetch<{ items: any[] }>('/support/tickets'),
      apiFetch<{ items: any[] }>('/support/faqs'),
    ]);
    setKycApps(k.applications || []);
    setSessionsData(s);
    setTickets(t.items || []);
    setFaqs(f.items || []);
  };

  useEffect(() => {
    loadSectionData().catch(() => {});
  }, []);

  const submitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/kyc/submit', {
        method: 'POST',
        body: JSON.stringify({
          nidNumber,
          fullNameSubmitted: profile?.user.full_name || 'User',
          dateOfBirth: '1995-05-12',
          presentAddress,
          permanentAddress,
          documents: [
            { docType: 'NID_FRONT', storageKey: `kyc/${nidNumber}-front.jpg` },
            { docType: 'NID_BACK', storageKey: `kyc/${nidNumber}-back.jpg` },
            { docType: 'SELFIE', storageKey: `kyc/${nidNumber}-selfie.jpg` },
          ],
        }),
      });
      setMsg('KYC application submitted for Compliance review!');
      loadSectionData();
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const changePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/auth/pin/change', {
        method: 'POST',
        body: JSON.stringify({ currentPin, newPin }),
      });
      setCurrentPin('');
      setNewPin('');
      setMsg('Transaction PIN updated successfully!');
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const createCurrencyWallet = async () => {
    setErr('');
    setMsg('');
    try {
      await apiFetch('/wallets', {
        method: 'POST',
        body: JSON.stringify({ currency: newCurrency }),
      });
      setMsg(`${newCurrency} wallet created!`);
      await refreshProfile();
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const createSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        category: 'GENERAL',
        subject: ticketSubject,
        message: ticketMessage,
      }),
    });
    setTicketSubject('');
    setTicketMessage('');
    setMsg('Support ticket opened!');
    loadSectionData();
  };

  const handleLogout = async () => {
    await logout();
    router.push('/auth/login');
  };

  return (
    <MobileShell title="Profile & Settings">
      <div className="space-y-4">
        {/* Sub Tabs */}
        <div className="grid grid-cols-4 gap-1.5">
          {(['ACCOUNT', 'KYC', 'SECURITY', 'SUPPORT'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`py-2 rounded-xl text-[11px] font-bold ${
                tab === t ? 'bg-[#E2136E] text-white' : 'dp-card text-[var(--dp-muted)]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {msg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">{msg}</div>}
        {err && <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs font-semibold">{err}</div>}

        {tab === 'ACCOUNT' && (
          <div className="space-y-4">
            <div className="dp-card p-4 space-y-2 text-xs">
              <div className="font-bold text-sm">{profile?.user.full_name}</div>
              <div className="text-[var(--dp-muted)]">{profile?.user.phone_number}</div>
              <div className="text-[var(--dp-muted)]">{profile?.user.email || 'No email set'}</div>
              <div className="pt-2 flex gap-2">
                <button
                  onClick={() => setLocale(locale === 'en' ? 'bn' : 'en')}
                  className="px-3 py-1.5 rounded-lg border border-[var(--dp-border)] font-semibold"
                >
                  Language: {locale === 'en' ? 'English' : 'বাংলা'}
                </button>
                <button
                  onClick={toggleTheme}
                  className="px-3 py-1.5 rounded-lg border border-[var(--dp-border)] font-semibold"
                >
                  Theme: {theme === 'light' ? 'Light' : 'Dark'}
                </button>
              </div>
            </div>

            {/* Wallets */}
            <div className="dp-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase text-[var(--dp-muted)] flex items-center gap-1.5">
                  <Wallet className="w-4 h-4" /> My Wallets
                </div>
                <div className="flex gap-1.5">
                  <select
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                  <button
                    onClick={createCurrencyWallet}
                    className="px-2.5 py-1 rounded-lg bg-[#E2136E] text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {profile?.wallets.map((w) => (
                  <div key={w.wallet_id} className="p-2.5 rounded-xl bg-black/5 flex justify-between text-xs">
                    <span className="font-bold">{w.currency} Wallet ({w.status})</span>
                    <span className="font-extrabold text-[var(--dp-primary)] tabular-nums">
                      {formatMoney(w.balance, w.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="w-full py-3 rounded-xl border border-red-300 text-red-600 font-bold text-xs flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" /> Sign Out of DeroPay
            </button>
          </div>
        )}

        {tab === 'KYC' && (
          <div className="space-y-4">
            <div className="dp-card p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-sm">
                <UserCheck className="w-4 h-4 text-[#E2136E]" />
                <span>Current KYC Tier: {profile?.user.kyc_tier}</span>
              </div>
              {kycApps.map((k) => (
                <div key={k.kyc_id} className="p-2.5 rounded-xl bg-black/5 flex justify-between">
                  <span>NID: {k.nid_number}</span>
                  <span className="font-bold">{k.status}</span>
                </div>
              ))}
            </div>

            <form onSubmit={submitKyc} className="dp-card p-4 space-y-3">
              <div className="text-xs font-bold">Submit / Upgrade KYC Verification</div>
              <input
                required
                placeholder="NID Number (10-17 digits)"
                value={nidNumber}
                onChange={(e) => setNidNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <input
                required
                placeholder="Present Address"
                value={presentAddress}
                onChange={(e) => setPresentAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <input
                required
                placeholder="Permanent Address"
                value={permanentAddress}
                onChange={(e) => setPermanentAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Submit KYC Application
              </button>
            </form>
          </div>
        )}

        {tab === 'SECURITY' && (
          <div className="space-y-4">
            <form onSubmit={changePin} className="dp-card p-4 space-y-2.5">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#E2136E]" /> Change Transaction PIN
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  required
                  maxLength={5}
                  placeholder="Current PIN"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs font-mono"
                />
                <input
                  type="password"
                  required
                  maxLength={5}
                  placeholder="New 5-Digit PIN"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs font-mono"
                />
              </div>
              <button className="w-full py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Update PIN
              </button>
            </form>

            <div className="dp-card p-4 space-y-2.5 text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#E2136E]" /> Trusted Devices
              </div>
              {sessionsData?.devices.map((d) => (
                <div key={d.device_id} className="p-2.5 rounded-xl bg-black/5 flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{d.device_name}</div>
                    <div className="text-[10px] text-[var(--dp-muted)]">
                      {d.platform} • {d.is_trusted ? 'Trusted' : 'Untrusted'} {d.revoked_at ? '(Revoked)' : ''}
                    </div>
                  </div>
                  {!d.revoked_at && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/auth/devices/${d.device_id}`, { method: 'DELETE' });
                        loadSectionData();
                      }}
                      className="p-1.5 text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="dp-card p-4 space-y-2 text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-[#E2136E]" /> Recent Login & Security Activity
              </div>
              {sessionsData?.recentActivity.slice(0, 6).map((log) => (
                <div key={log.log_id} className="flex justify-between py-1 border-b border-[var(--dp-border)]">
                  <span className="font-medium">{log.event_type}</span>
                  <span className="text-[10px] text-[var(--dp-muted)]">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'SUPPORT' && (
          <div className="space-y-4">
            <form onSubmit={createSupportTicket} className="dp-card p-4 space-y-2.5">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4 text-[#E2136E]" /> Open Support Ticket
              </div>
              <input
                required
                placeholder="Subject"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <textarea
                rows={3}
                required
                placeholder="Describe your issue..."
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Submit Ticket
              </button>
            </form>

            {tickets.length > 0 && (
              <div className="dp-card p-4 space-y-2 text-xs">
                <div className="font-bold">My Support Tickets</div>
                {tickets.map((t) => (
                  <div key={t.ticket_id} className="p-2.5 rounded-xl bg-black/5 flex justify-between">
                    <div>
                      <div className="font-bold">{t.subject}</div>
                      <div className="text-[10px] text-[var(--dp-muted)]">{t.ticket_no}</div>
                    </div>
                    <span className="font-bold text-[#E2136E]">{t.status}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="dp-card p-4 space-y-2.5 text-xs">
              <div className="font-bold">Frequently Asked Questions</div>
              {faqs.map((f) => (
                <div key={f.faq_id} className="border-b border-[var(--dp-border)] pb-2">
                  <div className="font-bold">{locale === 'bn' ? f.question_bn : f.question_en}</div>
                  <div className="text-[var(--dp-muted)] mt-0.5">
                    {locale === 'bn' ? f.answer_bn : f.answer_en}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MobileShell>
  );
}
