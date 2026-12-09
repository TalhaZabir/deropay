'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, getApiBaseUrl, getStoredTokens, makeIdempotencyKey } from '@/lib/api';

export default function AgentDashboardPage() {
  const { profile, formatMoney, refreshProfile } = useApp();
  const [dashboard, setDashboard] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Agent Registration
  const [regLocation, setRegLocation] = useState('');
  const [regDivision, setRegDivision] = useState('Dhaka');
  const [regDistrict, setRegDistrict] = useState('Dhaka');
  const [regThana, setRegThana] = useState('');

  // Cash-In Processing
  const [customerPhone, setCustomerPhone] = useState('');
  const [verifiedCustomer, setVerifiedCustomer] = useState<any>(null);
  const [cashInAmount, setCashInAmount] = useState('');
  const [agentPin, setAgentPin] = useState('');
  const [processing, setProcessing] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [txnSearch, setTxnSearch] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [d, n] = await Promise.all([
        apiFetch('/agents/dashboard'),
        apiFetch<{ items: any[] }>('/notifications?limit=8'),
      ]);
      setDashboard(d);
      setNotifications(n.items || []);
    } catch {
      setDashboard(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile) loadDashboard();
  }, [profile]);

  const handleRegisterAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/agents/register', {
        method: 'POST',
        body: JSON.stringify({
          location: regLocation,
          division: regDivision,
          district: regDistrict,
          thanaArea: regThana || regLocation,
        }),
      });
      setMessage('Agent application submitted! Ask Super Admin to approve your agent account.');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const verifyCustomer = async () => {
    setError('');
    setVerifiedCustomer(null);
    try {
      const res = await apiFetch(`/users/lookup?phone=${encodeURIComponent(customerPhone)}`);
      setVerifiedCustomer(res);
    } catch (ex: any) {
      setError(ex.message || 'Customer not found');
    }
  };

  const processCashIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setProcessing(true);
    try {
      const res = await apiFetch<ReceiptData>('/cash-in', {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('agtcin'),
        body: JSON.stringify({
          customerPhone,
          amount: cashInAmount,
          pin: agentPin,
        }),
      });
      setReceipt({ ...res, extraLabel: verifiedCustomer?.full_name || customerPhone });
      setCashInAmount('');
      setAgentPin('');
      await Promise.all([loadDashboard(), refreshProfile()]);
    } catch (ex: any) {
      setError(ex.message || 'Cash-In failed');
    } finally {
      setProcessing(false);
    }
  };

  const downloadSettlementCsv = async () => {
    const { accessToken } = getStoredTokens();
    const res = await fetch(`${getApiBaseUrl()}/statements/export.csv`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DeroPay-Agent-Report-${dashboard?.agent?.agent_code || 'report'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <PortalShell title="Agent Dashboard" subtitle="Loading agent console...">
        <div className="dp-card p-8 text-center text-sm text-[var(--dp-muted)]">Loading...</div>
      </PortalShell>
    );
  }

  if (!dashboard) {
    return (
      <PortalShell
        title="Agent Registration"
        subtitle="Join the authorized DeroPay Cash-In & Cash-Out Agent Network"
      >
        <div className="max-w-lg mx-auto dp-card p-6 space-y-4">
          <div className="flex items-center gap-2 font-bold text-lg">
            <UserCheck className="w-5 h-5 text-[#E2136E]" />
            <span>
              {profile?.agent
                ? `Agent Status: ${profile.agent.verification_status}`
                : 'Apply for an Authorized Agent Profile'}
            </span>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          {message && <p className="text-xs text-emerald-600">{message}</p>}

          {profile?.agent ? (
            <div className="p-4 rounded-xl bg-[var(--dp-primary-soft)] text-xs space-y-1">
              <div>
                Agent Code: <strong>{profile.agent.agent_code}</strong>
              </div>
              <div>
                Location: <strong>{profile.agent.location}</strong>
              </div>
              <div>
                Status: <strong>{profile.agent.verification_status}</strong>
              </div>
              <p className="text-[var(--dp-muted)] pt-1">
                Sign in with the Agent demo account (`01911000004`) to explore an approved Agent
                Dashboard, or approve this agent from Super Admin (`01611000005`).
              </p>
            </div>
          ) : (
            <form onSubmit={handleRegisterAgent} className="space-y-3">
              <input
                required
                placeholder="Shop / Outlet Location (e.g. Mirpur 10, Dhaka)"
                value={regLocation}
                onChange={(e) => setRegLocation(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Division"
                  value={regDivision}
                  onChange={(e) => setRegDivision(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
                <input
                  required
                  placeholder="District"
                  value={regDistrict}
                  onChange={(e) => setRegDistrict(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
                <input
                  required
                  placeholder="Thana/Area"
                  value={regThana}
                  onChange={(e) => setRegThana(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
              </div>
              <button className="w-full py-3 rounded-xl bg-[#E2136E] text-white font-bold text-sm">
                Submit Agent Application
              </button>
            </form>
          )}
        </div>
      </PortalShell>
    );
  }

  const { agent, analytics, recentTransactions, liquidityLogs } = dashboard;
  const filteredTxns = recentTransactions.filter(
    (t: any) =>
      !txnSearch ||
      t.reference_no?.toLowerCase().includes(txnSearch.toLowerCase()) ||
      t.customer_name?.toLowerCase().includes(txnSearch.toLowerCase()) ||
      t.customer_phone?.includes(txnSearch),
  );

  return (
    <PortalShell
      title={`Agent Console • ${agent.agent_code}`}
      subtitle={`${agent.location} • Commission Rate: ${(agent.commission_rate_bps / 100).toFixed(2)}%`}
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="dp-card p-4 border-l-4 border-l-[#E2136E]">
            <div className="text-xs text-[var(--dp-muted)]">Available Agent Liquidity</div>
            <div className="text-xl font-extrabold text-[var(--dp-primary)] tabular-nums mt-1">
              {formatMoney(agent.available_liquidity)}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Remaining Daily Limit</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.remainingDailyLimit || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Total Cash-In</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.total_cash_in || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Total Cash-Out</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.total_cash_out || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Commission Earned</div>
            <div className="text-xl font-extrabold text-emerald-600 tabular-nums mt-1">
              {formatMoney(analytics.total_commission || '0')}
            </div>
            <div className="text-[11px] text-[var(--dp-muted)]">
              This month: {formatMoney(analytics.monthly_commission || '0')}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Cash-In Processing Card */}
          <form onSubmit={processCashIn} className="dp-card p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">Process Customer Cash-In</h2>
              <button
                type="button"
                onClick={loadDashboard}
                className="p-1.5 rounded-lg border border-[var(--dp-border)]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-[var(--dp-muted)]">
              All Cash-In operations execute atomically through the centralized DeroPay Double-Entry
              Transaction Engine.
            </p>

            <div className="flex gap-2">
              <input
                type="tel"
                required
                placeholder="Customer Mobile (017XXXXXXXX)"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <button
                type="button"
                onClick={verifyCustomer}
                className="px-3 rounded-xl border border-[#E2136E] text-[#E2136E] text-xs font-bold"
              >
                Verify
              </button>
            </div>

            {verifiedCustomer && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-bold">{verifiedCustomer.full_name}</div>
                  <div>
                    {verifiedCustomer.phone_number} • {verifiedCustomer.kyc_tier}
                  </div>
                </div>
              </div>
            )}

            <input
              type="number"
              step="0.01"
              min="50"
              required
              placeholder="Cash-In Amount (BDT)"
              value={cashInAmount}
              onChange={(e) => setCashInAmount(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-lg font-bold tabular-nums"
            />

            <input
              type="password"
              required
              maxLength={5}
              pattern="\d{5}"
              placeholder="Agent 5-Digit PIN"
              value={agentPin}
              onChange={(e) => setAgentPin(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-mono"
            />

            <button
              type="submit"
              disabled={processing}
              className="w-full py-3 rounded-xl bg-[#E2136E] hover:bg-[#B80D3E] text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {processing ? 'Processing Cash-In...' : 'Execute Cash-In'}
            </button>
          </form>

          {/* Agent Transaction History & Settlement Export */}
          <div className="lg:col-span-2 dp-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-sm">Agent Cash-In & Cash-Out History</h2>
              <div className="flex gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--dp-muted)]" />
                  <input
                    placeholder="Search Ref or phone..."
                    value={txnSearch}
                    onChange={(e) => setTxnSearch(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
                  />
                </div>
                <button
                  onClick={downloadSettlementCsv}
                  className="px-3 py-1.5 rounded-lg border border-[#E2136E] text-[#E2136E] text-xs font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Settlement CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--dp-border)] text-left text-[var(--dp-muted)]">
                    <th className="py-2">Reference</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">Customer</th>
                    <th className="py-2">Amount</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dp-border)]">
                  {filteredTxns.map((tx: any) => (
                    <tr key={tx.transaction_id}>
                      <td className="py-2.5 font-mono">{tx.reference_no}</td>
                      <td className="py-2.5 font-bold">{tx.txn_type}</td>
                      <td className="py-2.5">
                        <div>{tx.customer_name}</div>
                        <div className="text-[10px] text-[var(--dp-muted)]">{tx.customer_phone}</div>
                      </td>
                      <td className="py-2.5 font-extrabold tabular-nums">
                        {formatMoney(tx.amount)}
                      </td>
                      <td className="py-2.5 font-semibold text-emerald-600">{tx.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Liquidity Logs & Notifications */}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="dp-card p-5 space-y-3">
            <h3 className="font-bold text-sm">Agent Liquidity Ledger Trail</h3>
            <div className="divide-y divide-[var(--dp-border)] text-xs">
              {liquidityLogs.map((l: any) => (
                <div key={l.liquidity_log_id} className="py-2 flex justify-between">
                  <div>
                    <div className="font-bold">{l.reason}</div>
                    <div className="text-[10px] text-[var(--dp-muted)]">
                      {new Date(l.created_at).toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold tabular-nums">{formatMoney(l.delta_amount)}</div>
                    <div className="text-[10px] text-[var(--dp-muted)]">
                      After: {formatMoney(l.balance_after)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="dp-card p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#E2136E]" /> Agent Notifications
            </h3>
            <div className="space-y-2 text-xs">
              {notifications.map((n) => (
                <div key={n.notification_id} className="p-2.5 rounded-xl bg-black/5">
                  <div className="font-bold">{n.title}</div>
                  <div className="text-[11px] text-[var(--dp-muted)]">{n.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </PortalShell>
  );
}
