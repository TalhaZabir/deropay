'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Snowflake,
  Users,
} from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

type AdminTab =
  | 'OVERVIEW'
  | 'USERS'
  | 'KYC'
  | 'MERCHANTS_AGENTS'
  | 'TRANSACTIONS'
  | 'FINANCE'
  | 'SECURITY';

export default function SuperAdminPage() {
  const { profile, formatMoney } = useApp();
  const [tab, setTab] = useState<AdminTab>('OVERVIEW');
  const [overview, setOverview] = useState<any>(null);
  const [platformAnalytics, setPlatformAnalytics] = useState<{
    byTransactionType: any[];
    dailyVolume: any[];
  }>({ byTransactionType: [], dailyVolume: [] });
  const [health, setHealth] = useState<any>(null);

  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [kycApps, setKycApps] = useState<any[]>([]);
  const [merchants, setMerchants] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [txnSearch, setTxnSearch] = useState('');
  const [fees, setFees] = useState<any[]>([]);
  const [limits, setLimits] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [fraudAlerts, setFraudAlerts] = useState<any[]>([]);
  const [riskRules, setRiskRules] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [settings, setSettings] = useState<any[]>([]);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [accessDenied, setAccessDenied] = useState(false);

  const loadAll = async () => {
    setError('');
    setAccessDenied(false);
    try {
      const [
        ov,
        pa,
        hl,
        us,
        ky,
        mr,
        ag,
        st,
        tx,
        fe,
        lm,
        rc,
        fa,
        rr,
        al,
        ss,
      ] = await Promise.all([
        apiFetch('/admin/overview'),
        apiFetch<{ byTransactionType: any[]; dailyVolume: any[] }>('/analytics/platform'),
        apiFetch('/health', { skipAuth: true }),
        apiFetch<{ items: any[] }>('/admin/users'),
        apiFetch<{ items: any[] }>('/admin/kyc'),
        apiFetch<{ items: any[] }>('/admin/merchants'),
        apiFetch<{ items: any[] }>('/admin/agents'),
        apiFetch<{ items: any[] }>('/admin/settlements'),
        apiFetch<{ items: any[] }>('/transactions?limit=50'),
        apiFetch<{ items: any[] }>('/admin/fees'),
        apiFetch<{ items: any[] }>('/admin/limits'),
        apiFetch<{ items: any[] }>('/admin/reconciliations'),
        apiFetch<{ items: any[] }>('/admin/fraud-alerts'),
        apiFetch<{ items: any[] }>('/admin/risk-rules'),
        apiFetch<{ items: any[] }>('/admin/audit-logs'),
        apiFetch<{ items: any[] }>('/admin/settings'),
      ]);
      setOverview(ov);
      setPlatformAnalytics(pa);
      setHealth(hl);
      setUsers(us.items || []);
      setKycApps(ky.items || []);
      setMerchants(mr.items || []);
      setAgents(ag.items || []);
      setSettlements(st.items || []);
      setTransactions(tx.items || []);
      setFees(fe.items || []);
      setLimits(lm.items || []);
      setReconciliations(rc.items || []);
      setFraudAlerts(fa.items || []);
      setRiskRules(rr.items || []);
      setAuditLogs(al.items || []);
      setSettings(ss.items || []);
    } catch (ex: any) {
      if (ex.status === 403) {
        setAccessDenied(true);
      } else {
        setError(ex.message || 'Failed to load admin console');
      }
    }
  };

  useEffect(() => {
    if (profile) loadAll();
  }, [profile]);

  const searchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ items: any[] }>(
      `/admin/users?q=${encodeURIComponent(userSearch)}`,
    );
    setUsers(res.items || []);
  };

  const searchTransactions = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ items: any[] }>(
      `/transactions?limit=50&search=${encodeURIComponent(txnSearch)}`,
    );
    setTransactions(res.items || []);
  };

  const toggleUserStatus = async (userId: string, current: string) => {
    const next = current === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await apiFetch(`/admin/users/${userId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status: next, reason: `Admin toggled to ${next}` }),
    });
    setMessage(`User status updated to ${next} (audit logged).`);
    loadAll();
  };

  const toggleWalletStatus = async (walletId: string, current: string) => {
    const next = current === 'ACTIVE' ? 'FROZEN' : 'ACTIVE';
    await apiFetch(`/admin/wallets/${walletId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status: next, reason: `Admin toggled wallet to ${next}` }),
    });
    setMessage(`Wallet status updated to ${next} (audit logged).`);
    loadAll();
  };

  const reviewKyc = async (kycId: string, decision: 'APPROVED' | 'REJECTED') => {
    await apiFetch(`/admin/kyc/${kycId}/review`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        kycTier: decision === 'APPROVED' ? 'STANDARD' : undefined,
        notes: decision === 'APPROVED' ? 'Verified by Compliance' : 'Document unclear',
      }),
    });
    setMessage(`KYC ${decision} successfully.`);
    loadAll();
  };

  const setMerchantStatus = async (merchantId: string, status: 'APPROVED' | 'REJECTED' | 'SUSPENDED') => {
    await apiFetch(`/admin/merchants/${merchantId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    setMessage(`Merchant marked ${status}.`);
    loadAll();
  };

  const setAgentStatus = async (agentId: string, status: 'APPROVED' | 'REJECTED' | 'SUSPENDED') => {
    await apiFetch(`/admin/agents/${agentId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    setMessage(`Agent marked ${status}.`);
    loadAll();
  };

  const settleMerchant = async (settlementId: string) => {
    try {
      await apiFetch(`/admin/settlements/${settlementId}/settle`, { method: 'POST' });
      setMessage('Settlement processed atomically through double-entry ledger!');
      loadAll();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const reverseTransaction = async (transactionId: string) => {
    try {
      await apiFetch(`/admin/transactions/${transactionId}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Super Admin Reversal via Governance Console' }),
      });
      setMessage('Transaction reversed via compensating ledger entry!');
      loadAll();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const runReconciliation = async () => {
    const run = await apiFetch('/admin/reconcile', { method: 'POST' });
    setMessage(
      `Reconciliation finished: ${run.status} (${run.total_wallets_checked} wallets checked, ${run.mismatched_wallets} mismatches)`,
    );
    loadAll();
  };

  const updateFee = async (fee: any, nextFixed: string, nextBps: number) => {
    await apiFetch('/admin/fees', {
      method: 'POST',
      body: JSON.stringify({
        feeId: fee.fee_id,
        txnType: fee.txn_type,
        fixedFeeMinor: nextFixed,
        percentageBps: nextBps,
      }),
    });
    setMessage(`Updated fee structure for ${fee.txn_type}.`);
    loadAll();
  };

  const toggleRiskRule = async (rule: any) => {
    await apiFetch(`/admin/risk-rules/${rule.rule_code}`, {
      method: 'PATCH',
      body: JSON.stringify({ isEnabled: !rule.is_enabled }),
    });
    setMessage(`Risk rule ${rule.rule_code} ${!rule.is_enabled ? 'enabled' : 'disabled'}.`);
    loadAll();
  };

  const resolveFraudAlert = async (alertId: string, status: 'ACKNOWLEDGED' | 'ESCALATED' | 'DISMISSED') => {
    await apiFetch(`/admin/fraud-alerts/${alertId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    loadAll();
  };

  if (accessDenied) {
    return (
      <PortalShell title="Super Admin Console" subtitle="Restricted Governance Access">
        <div className="max-w-lg mx-auto dp-card p-6 text-center space-y-3">
          <ShieldCheck className="w-10 h-10 text-[#E2136E] mx-auto" />
          <h2 className="font-bold text-lg">Administrator Privileges Required</h2>
          <p className="text-xs text-[var(--dp-muted)]">
            Your current account does not hold an administrative role (`SUPER_ADMIN`,
            `FINANCE_ADMIN`, or `COMPLIANCE_OFFICER`). Sign in with the Super Admin demo account
            (`01611000005`) from `/auth/login` to access the governance console.
          </p>
        </div>
      </PortalShell>
    );
  }

  return (
    <PortalShell
      title="DeroPay Super Admin Governance Console"
      subtitle="Users, KYC, Merchants, Agents, Double-Entry Ledger Reconciliation, Risk & Audit Trails"
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {message && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 items-center">
          {(
            [
              ['OVERVIEW', 'Overview & Analytics'],
              ['USERS', 'Users & Wallets'],
              ['KYC', 'KYC Queue'],
              ['MERCHANTS_AGENTS', 'Merchants & Agents'],
              ['TRANSACTIONS', 'Transactions & Reversals'],
              ['FINANCE', 'Fees, Limits & Reconcile'],
              ['SECURITY', 'Fraud, Audit & Settings'],
            ] as [AdminTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                tab === key
                  ? 'bg-[#E2136E] text-white'
                  : 'dp-card text-[var(--dp-muted)] hover:text-[var(--dp-text)]'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            onClick={loadAll}
            className="ml-auto px-3 py-2 rounded-xl border border-[var(--dp-border)] text-xs font-semibold flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {tab === 'OVERVIEW' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="dp-card p-4 border-l-4 border-l-[#E2136E]">
                <div className="text-xs text-[var(--dp-muted)]">Total Platform Volume</div>
                <div className="text-xl font-extrabold text-[var(--dp-primary)] tabular-nums mt-1">
                  {formatMoney(overview.transactions.total_volume)}
                </div>
                <div className="text-[11px] text-[var(--dp-muted)]">
                  {overview.transactions.successful_txns} successful / {overview.transactions.failed_txns} failed
                </div>
              </div>
              <div className="dp-card p-4">
                <div className="text-xs text-[var(--dp-muted)]">Platform Fee Revenue</div>
                <div className="text-xl font-extrabold text-emerald-600 tabular-nums mt-1">
                  {formatMoney(overview.platformRevenue)}
                </div>
                <div className="text-[11px] text-[var(--dp-muted)]">
                  Total Float: {formatMoney(overview.wallets.total_float)}
                </div>
              </div>
              <div className="dp-card p-4">
                <div className="text-xs text-[var(--dp-muted)]">Users / Wallets</div>
                <div className="text-xl font-extrabold tabular-nums mt-1">
                  {overview.users.active_users} / {overview.users.total_users}
                </div>
                <div className="text-[11px] text-[var(--dp-muted)]">
                  {overview.wallets.total_wallets} wallets • {overview.pendingKyc} pending KYC
                </div>
              </div>
              <div className="dp-card p-4">
                <div className="text-xs text-[var(--dp-muted)]">Network & Risk</div>
                <div className="text-sm font-bold mt-1">
                  {overview.merchants.approved_merchants} Merchants • {overview.agents.approved_agents} Agents
                </div>
                <div className="text-[11px] text-amber-600 font-semibold mt-1">
                  {overview.openFraudAlerts} Open Fraud Alerts • API: {health?.status || 'ok'}
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-[#E2136E]" /> Volume by Transaction Type
                </h3>
                <div className="space-y-2.5">
                  {platformAnalytics.byTransactionType.map((row) => (
                    <div key={row.txn_type} className="flex items-center justify-between text-xs border-b border-[var(--dp-border)] pb-1.5">
                      <div>
                        <span className="font-bold">{row.txn_type}</span>{' '}
                        <span className="text-[var(--dp-muted)]">({row.count} txns)</span>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="font-bold">{formatMoney(row.volume)}</span>
                        <span className="text-[10px] text-emerald-600 ml-2">
                          +{formatMoney(row.fees)} fee
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm">14-Day Transaction Volume</h3>
                <div className="space-y-2 text-xs">
                  {platformAnalytics.dailyVolume.map((d) => (
                    <div key={d.day} className="flex justify-between border-b border-[var(--dp-border)] pb-1">
                      <span className="font-mono">{d.day}</span>
                      <span>{d.count} txns</span>
                      <span className="font-bold tabular-nums">{formatMoney(d.volume)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'USERS' && (
          <div className="dp-card p-5 space-y-4">
            <form onSubmit={searchUsers} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--dp-muted)]" />
                <input
                  placeholder="Search user name, phone, or email..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
              </div>
              <button className="px-4 py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> Search
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--dp-border)] text-left text-[var(--dp-muted)]">
                    <th className="py-2">User</th>
                    <th className="py-2">KYC Tier</th>
                    <th className="py-2">BDT Balance</th>
                    <th className="py-2">Account</th>
                    <th className="py-2">Wallet</th>
                    <th className="py-2">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dp-border)]">
                  {users.map((u) => (
                    <tr key={u.user_id}>
                      <td className="py-2.5">
                        <div className="font-bold">{u.full_name}</div>
                        <div className="text-[10px] text-[var(--dp-muted)]">{u.phone_number}</div>
                      </td>
                      <td className="py-2.5 font-semibold">{u.kyc_tier}</td>
                      <td className="py-2.5 font-bold tabular-nums">
                        {u.balance !== null ? formatMoney(u.balance) : '—'}
                      </td>
                      <td className="py-2.5 font-bold">{u.status}</td>
                      <td className="py-2.5 font-bold">{u.wallet_status || '—'}</td>
                      <td className="py-2.5 flex gap-1.5">
                        <button
                          onClick={() => toggleUserStatus(u.user_id, u.status)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--dp-border)] font-semibold hover:border-[#E2136E]"
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                        </button>
                        {u.wallet_id && (
                          <button
                            onClick={() => toggleWalletStatus(u.wallet_id, u.wallet_status)}
                            className="px-2.5 py-1 rounded-lg border border-blue-300 text-blue-600 font-semibold flex items-center gap-1"
                          >
                            <Snowflake className="w-3 h-3" />
                            {u.wallet_status === 'ACTIVE' ? 'Freeze' : 'Unfreeze'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'KYC' && (
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-sm">KYC Verification Queue</h2>
            {kycApps.length === 0 ? (
              <p className="text-xs text-[var(--dp-muted)]">No KYC applications submitted yet.</p>
            ) : (
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {kycApps.map((k) => (
                  <div key={k.kyc_id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold">{k.full_name_submitted} ({k.phone_number})</div>
                      <div className="text-[var(--dp-muted)]">
                        NID: <span className="font-mono">{k.nid_number}</span> • Address: {k.present_address}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{k.status}</span>
                      {(k.status === 'SUBMITTED' || k.status === 'UNDER_REVIEW') && (
                        <>
                          <button
                            onClick={() => reviewKyc(k.kyc_id, 'APPROVED')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                          >
                            Approve (STANDARD)
                          </button>
                          <button
                            onClick={() => reviewKyc(k.kyc_id, 'REJECTED')}
                            className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 font-bold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'MERCHANTS_AGENTS' && (() => {
          const pendingMerchants = merchants.filter((m) => m.verification_status === 'PENDING');
          const managedMerchants = merchants.filter((m) => m.verification_status !== 'PENDING');
          const pendingAgents = agents.filter((a) => a.verification_status === 'PENDING');
          const managedAgents = agents.filter((a) => a.verification_status !== 'PENDING');

          const statusBadge = (status: string) => {
            if (status === 'APPROVED') {
              return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30';
            }
            if (status === 'PENDING') {
              return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30';
            }
            return 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30';
          };

          return (
            <div className="space-y-6">
              {/* Pending Approval Queue (Items move out as soon as Approved/Rejected) */}
              {(pendingMerchants.length > 0 || pendingAgents.length > 0) && (
                <div className="dp-card p-5 border-l-4 border-l-amber-500 space-y-4">
                  <h3 className="font-bold text-sm flex items-center gap-2">
                    <span>Pending Approvals Queue</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                      {pendingMerchants.length + pendingAgents.length} pending
                    </span>
                  </h3>
                  <div className="divide-y divide-[var(--dp-border)] text-xs">
                    {pendingMerchants.map((m) => (
                      <div key={m.merchant_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold flex items-center gap-2">
                            <span>{m.business_name} ({m.merchant_code})</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E2136E]/15 text-[#E2136E]">
                              MERCHANT
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--dp-muted)]">
                            {m.phone_number} • Category: {m.category}
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => setMerchantStatus(m.merchant_id, 'APPROVED')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => setMerchantStatus(m.merchant_id, 'REJECTED')}
                            className="px-3 py-1.5 rounded-lg border border-red-400 text-red-500 hover:bg-red-500/10 font-bold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                    {pendingAgents.map((a) => (
                      <div key={a.agent_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold flex items-center gap-2">
                            <span>{a.full_name} ({a.agent_code})</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-500">
                              AGENT
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--dp-muted)]">
                            {a.location} • {a.phone_number}
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => setAgentStatus(a.agent_id, 'APPROVED')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => setAgentStatus(a.agent_id, 'REJECTED')}
                            className="px-3 py-1.5 rounded-lg border border-red-400 text-red-500 hover:bg-red-500/10 font-bold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="dp-card p-5 space-y-3">
                  <h3 className="font-bold text-sm">
                    Managed Merchants ({managedMerchants.length})
                  </h3>
                  {managedMerchants.length === 0 ? (
                    <p className="text-xs text-[var(--dp-muted)]">No reviewed merchants yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--dp-border)] text-xs">
                      {managedMerchants.map((m) => (
                        <div key={m.merchant_id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold flex items-center gap-2">
                              <span>{m.business_name} ({m.merchant_code})</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge(m.verification_status)}`}>
                                {m.verification_status}
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--dp-muted)] mt-0.5">
                              {m.phone_number} • Balance: {formatMoney(m.wallet_balance || 0)}
                            </div>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            {m.verification_status === 'APPROVED' ? (
                              <button
                                onClick={() => setMerchantStatus(m.merchant_id, 'SUSPENDED')}
                                className="px-2.5 py-1 rounded-lg border border-red-400 text-red-500 hover:bg-red-500/10 font-bold"
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                onClick={() => setMerchantStatus(m.merchant_id, 'APPROVED')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                              >
                                Reactivate
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="dp-card p-5 space-y-3">
                  <h3 className="font-bold text-sm">
                    Managed Agents ({managedAgents.length})
                  </h3>
                  {managedAgents.length === 0 ? (
                    <p className="text-xs text-[var(--dp-muted)]">No reviewed agents yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--dp-border)] text-xs">
                      {managedAgents.map((a) => (
                        <div key={a.agent_id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold flex items-center gap-2">
                              <span>{a.full_name} ({a.agent_code})</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge(a.verification_status)}`}>
                                {a.verification_status}
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--dp-muted)] mt-0.5">
                              {a.location} • Liquidity: {formatMoney(a.wallet_balance || 0)}
                            </div>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            {a.verification_status === 'APPROVED' ? (
                              <button
                                onClick={() => setAgentStatus(a.agent_id, 'SUSPENDED')}
                                className="px-2.5 py-1 rounded-lg border border-red-400 text-red-500 hover:bg-red-500/10 font-bold"
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                onClick={() => setAgentStatus(a.agent_id, 'APPROVED')}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                              >
                                Reactivate
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm">Merchant Settlement Queue</h3>
                {settlements.length === 0 ? (
                  <p className="text-xs text-[var(--dp-muted)]">No settlement requests yet.</p>
                ) : (
                  <div className="divide-y divide-[var(--dp-border)] text-xs">
                    {settlements.map((s) => (
                      <div key={s.settlement_id} className="py-2.5 flex items-center justify-between">
                        <div>
                          <div className="font-bold">{s.business_name} ({s.merchant_code})</div>
                          <div className="text-[10px] text-[var(--dp-muted)]">
                            {s.bank_name} • {s.account_number}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-extrabold tabular-nums">{formatMoney(s.net_amount)}</span>
                          {s.status === 'PENDING' ? (
                            <button
                              onClick={() => settleMerchant(s.settlement_id)}
                              className="px-3 py-1.5 rounded-lg bg-[#E2136E] text-white font-bold"
                            >
                              Process Settlement
                            </button>
                          ) : (
                            <span className="font-bold text-emerald-600">{s.status}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {tab === 'TRANSACTIONS' && (
          <div className="dp-card p-5 space-y-4">
            <form onSubmit={searchTransactions} className="flex gap-2">
              <input
                placeholder="Search Ref No, name, or phone..."
                value={txnSearch}
                onChange={(e) => setTxnSearch(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <button className="px-4 py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Search
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--dp-border)] text-left text-[var(--dp-muted)]">
                    <th className="py-2">Reference</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">Sender → Receiver</th>
                    <th className="py-2">Amount / Fee</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dp-border)]">
                  {transactions.map((t) => (
                    <tr key={t.transaction_id}>
                      <td className="py-2 font-mono">{t.reference_no}</td>
                      <td className="py-2 font-bold">{t.txn_type}</td>
                      <td className="py-2">
                        {t.sender_name || 'External'} → {t.receiver_name || t.merchant_name || 'External'}
                      </td>
                      <td className="py-2 tabular-nums">
                        <strong>{formatMoney(t.amount)}</strong> ({formatMoney(t.fee)})
                      </td>
                      <td className="py-2 font-bold">{t.status}</td>
                      <td className="py-2">
                        {t.status === 'SUCCESSFUL' && (
                          <button
                            onClick={() => reverseTransaction(t.transaction_id)}
                            className="px-2.5 py-1 rounded border border-red-300 text-red-600 font-bold"
                          >
                            Reverse
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'FINANCE' && (
          <div className="space-y-6">
            {/* Double-Entry Reconciliation */}
            <div className="dp-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-sm flex items-center gap-1.5">
                    <Scale className="w-4 h-4 text-[#E2136E]" /> Double-Entry Ledger Reconciliation
                  </h2>
                  <p className="text-xs text-[var(--dp-muted)]">
                    Verifies every wallet balance equals its underlying journal_lines and global Debits = Credits.
                  </p>
                </div>
                <button
                  onClick={runReconciliation}
                  className="px-4 py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold"
                >
                  Run Ledger Reconciliation Now
                </button>
              </div>
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {reconciliations.map((r) => (
                  <div key={r.run_id} className="py-2.5 flex flex-wrap justify-between gap-2">
                    <div>
                      <span
                        className={`font-bold ${
                          r.status === 'BALANCED' ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {r.status}
                      </span>{' '}
                      • {r.total_wallets_checked} wallets checked ({r.mismatched_wallets} mismatches)
                    </div>
                    <div className="font-mono">
                      Debits: {formatMoney(r.total_ledger_debits)} | Credits: {formatMoney(r.total_ledger_credits)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Fee Structures & Limits */}
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-[#E2136E]" /> Fee Structures
                </h3>
                <div className="divide-y divide-[var(--dp-border)] text-xs">
                  {fees.map((f) => (
                    <div key={f.fee_id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{f.txn_type}</div>
                        <div className="text-[10px] text-[var(--dp-muted)]">
                          Fixed: {formatMoney(f.fixed_fee)} • {(f.percentage_bps / 100).toFixed(2)}%
                        </div>
                      </div>
                      <button
                        onClick={() => updateFee(f, f.fixed_fee, f.percentage_bps)}
                        className="px-2.5 py-1 rounded border border-[var(--dp-border)] text-[11px] font-semibold"
                      >
                        Re-apply
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm">KYC Tier Limits</h3>
                <div className="divide-y divide-[var(--dp-border)] text-xs max-h-80 overflow-y-auto">
                  {limits.map((l) => (
                    <div key={l.limit_id} className="py-2 flex justify-between">
                      <div>
                        <span className="font-bold">{l.kyc_tier}</span> • {l.txn_type}
                      </div>
                      <div className="tabular-nums text-[var(--dp-muted)]">
                        Max/txn: {formatMoney(l.per_txn_max)} • Daily: {formatMoney(l.daily_max_amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'SECURITY' && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" /> Fraud Alerts
                </h3>
                {fraudAlerts.length === 0 ? (
                  <p className="text-xs text-[var(--dp-muted)]">No fraud alerts recorded.</p>
                ) : (
                  <div className="divide-y divide-[var(--dp-border)] text-xs">
                    {fraudAlerts.map((fa) => (
                      <div key={fa.alert_id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{fa.rule_code} ({fa.severity})</div>
                          <div className="text-[10px] text-[var(--dp-muted)]">
                            {fa.full_name} • Score {fa.risk_score} • {fa.status}
                          </div>
                        </div>
                        {fa.status === 'OPEN' && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => resolveFraudAlert(fa.alert_id, 'ACKNOWLEDGED')}
                              className="px-2 py-1 rounded bg-amber-600 text-white font-bold"
                            >
                              Acknowledge
                            </button>
                            <button
                              onClick={() => resolveFraudAlert(fa.alert_id, 'DISMISSED')}
                              className="px-2 py-1 rounded border border-[var(--dp-border)]"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="dp-card p-5 space-y-3">
                <h3 className="font-bold text-sm">Configurable Risk Rules</h3>
                <div className="divide-y divide-[var(--dp-border)] text-xs">
                  {riskRules.map((rr) => (
                    <div key={rr.rule_code} className="py-2.5 flex items-center justify-between">
                      <div>
                        <div className="font-bold">{rr.name}</div>
                        <div className="text-[10px] text-[var(--dp-muted)]">
                          {rr.rule_code} • Action: {rr.action}
                        </div>
                      </div>
                      <button
                        onClick={() => toggleRiskRule(rr)}
                        className={`px-3 py-1 rounded-lg font-bold ${
                          rr.is_enabled
                            ? 'bg-emerald-600 text-white'
                            : 'border border-[var(--dp-border)] text-[var(--dp-muted)]'
                        }`}
                      >
                        {rr.is_enabled ? 'ENABLED' : 'DISABLED'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="dp-card p-5 space-y-3">
              <h3 className="font-bold text-sm">Immutable Hash-Chained Audit Logs</h3>
              <div className="divide-y divide-[var(--dp-border)] text-xs max-h-72 overflow-y-auto">
                {auditLogs.map((al) => (
                  <div key={al.audit_id} className="py-2 flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#E2136E]">{al.action}</span> on{' '}
                      <span className="font-mono">{al.entity_type}</span> ({al.actor_role})
                    </div>
                    <div className="font-mono text-[10px] text-[var(--dp-muted)]">
                      hash:{al.entry_hash?.slice(0, 14)}… • {new Date(al.created_at).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="dp-card p-5 space-y-2 text-xs">
              <h3 className="font-bold text-sm">Platform System Settings</h3>
              {settings.map((s) => (
                <div key={s.setting_key} className="p-2.5 rounded-xl bg-black/5 flex flex-wrap justify-between gap-2">
                  <span className="font-bold font-mono">{s.setting_key}</span>
                  <span className="font-mono text-[11px] text-[var(--dp-muted)]">
                    {JSON.stringify(s.setting_value)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
