'use client';

import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Copy,
  Download,
  Landmark,
  QrCode,
  RefreshCw,
  Search,
  Store,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useApp } from '@/context/AppContext';
import { apiFetch, getApiBaseUrl, getStoredTokens } from '@/lib/api';

export default function MerchantDashboardPage() {
  const { profile, formatMoney, refreshProfile } = useApp();
  const [dashboard, setDashboard] = useState<any>(null);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [tab, setTab] = useState<'OVERVIEW' | 'QR' | 'REFUNDS' | 'SETTLEMENTS' | 'STAFF'>('OVERVIEW');

  const [regName, setRegName] = useState('');
  const [regCat, setRegCat] = useState('Retail');
  const [regModel, setRegModel] = useState<'INSTANT' | 'T_PLUS_1' | 'WEEKLY'>('T_PLUS_1');

  const [qrAmount, setQrAmount] = useState('');
  const [generatedQr, setGeneratedQr] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [settleBankId, setSettleBankId] = useState('');
  const [settleAmount, setSettleAmount] = useState('');

  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<'MANAGER' | 'CASHIER' | 'VIEWER'>('CASHIER');

  const [bizName, setBizName] = useState('');
  const [bizCat, setBizCat] = useState('');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [d, r, b, n] = await Promise.all([
        apiFetch('/merchants/dashboard'),
        apiFetch<{ items: any[] }>('/refunds'),
        apiFetch<{ items: any[] }>('/bank-accounts'),
        apiFetch<{ items: any[] }>('/notifications?limit=8'),
      ]);
      setDashboard(d);
      setBizName(d.merchant.business_name);
      setBizCat(d.merchant.category);
      setRefunds(r.items || []);
      setBankAccounts(b.items || []);
      if (b.items?.[0] && !settleBankId) setSettleBankId(b.items[0].account_id);
      setNotifications(n.items || []);
    } catch {
      setDashboard(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile) {
      loadDashboard();
    }
  }, [profile]);

  const handleRegisterMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/merchants/register', {
        method: 'POST',
        body: JSON.stringify({ businessName: regName, category: regCat, settlementModel: regModel }),
      });
      setMessage('Merchant application submitted! Ask Super Admin to approve your merchant account.');
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const generateMerchantQr = async (type: 'MERCHANT_STATIC' | 'MERCHANT_DYNAMIC') => {
    setError('');
    try {
      const res = await apiFetch('/qr/generate', {
        method: 'POST',
        body: JSON.stringify({
          qrType: type,
          amount: type === 'MERCHANT_DYNAMIC' ? qrAmount : undefined,
        }),
      });
      setGeneratedQr(res);
      loadDashboard();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const approveRefund = async (refundId: string) => {
    setError('');
    setMessage('');
    try {
      await apiFetch(`/refunds/${refundId}/approve`, { method: 'POST' });
      setMessage('Refund approved and compensating ledger entry posted!');
      loadDashboard();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const requestSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiFetch('/merchants/settlements', {
        method: 'POST',
        body: JSON.stringify({ bankAccountId: settleBankId, amount: settleAmount }),
      });
      setSettleAmount('');
      setMessage('Settlement payout request submitted!');
      loadDashboard();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const addStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/merchants/staff', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: staffPhone, staffRole }),
      });
      setStaffPhone('');
      setMessage('Staff member added!');
      loadDashboard();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const removeStaff = async (staffId: string) => {
    await apiFetch(`/merchants/staff/${staffId}`, { method: 'DELETE' });
    loadDashboard();
  };

  const updateBizProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/merchants/profile', {
      method: 'PATCH',
      body: JSON.stringify({ businessName: bizName, category: bizCat }),
    });
    setMessage('Merchant profile updated!');
    loadDashboard();
  };

  const downloadCsvReport = async () => {
    const { accessToken } = getStoredTokens();
    const res = await fetch(`${getApiBaseUrl()}/statements/export.csv`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DeroPay-Merchant-Report-${dashboard?.merchant?.merchant_code || 'report'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <PortalShell title="Merchant Dashboard" subtitle="Loading merchant console...">
        <div className="dp-card p-8 text-center text-sm text-[var(--dp-muted)]">Loading...</div>
      </PortalShell>
    );
  }

  if (!dashboard) {
    return (
      <PortalShell
        title="Merchant Registration"
        subtitle="Activate a verified DeroPay Merchant account"
      >
        <div className="max-w-lg mx-auto dp-card p-6 space-y-4">
          <div className="flex items-center gap-2 font-bold text-lg">
            <Store className="w-5 h-5 text-[#E2136E]" />
            <span>
              {profile?.merchant
                ? `Merchant Application: ${profile.merchant.verification_status}`
                : 'Apply for a DeroPay Merchant Account'}
            </span>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          {message && <p className="text-xs text-emerald-600">{message}</p>}

          {profile?.merchant ? (
            <div className="p-4 rounded-xl bg-[var(--dp-primary-soft)] text-xs space-y-1">
              <div>
                Business: <strong>{profile.merchant.business_name}</strong> ({profile.merchant.merchant_code})
              </div>
              <div>
                Status: <strong>{profile.merchant.verification_status}</strong>
              </div>
              <p className="text-[var(--dp-muted)] pt-1">
                Sign in with the Super Admin demo account (`01611000005`) or switch to the Merchant
                demo account (`01811000003`) to explore the approved Merchant Dashboard.
              </p>
            </div>
          ) : (
            <form onSubmit={handleRegisterMerchant} className="space-y-3">
              <input
                required
                placeholder="Business Name (e.g. Dhaka Fresh Mart)"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
              />
              <input
                required
                placeholder="Category (e.g. Supermarket, Dining, Electronics)"
                value={regCat}
                onChange={(e) => setRegCat(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
              />
              <select
                value={regModel}
                onChange={(e) => setRegModel(e.target.value as any)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-sm"
              >
                <option value="INSTANT">Instant Settlement</option>
                <option value="T_PLUS_1">T+1 Settlement</option>
                <option value="WEEKLY">Weekly Settlement</option>
              </select>
              <button className="w-full py-3 rounded-xl bg-[#E2136E] text-white font-bold text-sm">
                Submit Merchant Application
              </button>
            </form>
          )}
        </div>
      </PortalShell>
    );
  }

  const { merchant, analytics, recentTransactions, settlements, staff, qrCodes } = dashboard;
  const filteredTxns = recentTransactions.filter(
    (t: any) =>
      !searchQuery ||
      t.reference_no?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.customer_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.customer_phone?.includes(searchQuery),
  );

  return (
    <PortalShell
      title={`${merchant.business_name} (${merchant.merchant_code})`}
      subtitle={`${merchant.category} • Settlement Model: ${merchant.settlement_model} • MDR: ${(merchant.commission_rate_bps / 100).toFixed(2)}%`}
    >
      <div className="space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}
        {message && (
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{message}</span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="dp-card p-4 border-l-4 border-l-[#E2136E]">
            <div className="text-xs text-[var(--dp-muted)]">Available Balance</div>
            <div className="text-xl font-extrabold text-[var(--dp-primary)] tabular-nums mt-1">
              {formatMoney(merchant.wallet_balance)}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Total Sales</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.total_sales || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Daily Revenue</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.daily_revenue || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Monthly Sales</div>
            <div className="text-xl font-extrabold tabular-nums mt-1">
              {formatMoney(analytics.monthly_sales || '0')}
            </div>
          </div>
          <div className="dp-card p-4">
            <div className="text-xs text-[var(--dp-muted)]">Avg Ticket / Refunds</div>
            <div className="text-lg font-extrabold tabular-nums mt-1">
              {formatMoney(Math.round(Number(analytics.avg_txn_value || 0)))}
            </div>
            <div className="text-[11px] text-[var(--dp-muted)]">
              {analytics.total_txns} txns • {analytics.refunded_count} refunds
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          {(['OVERVIEW', 'QR', 'REFUNDS', 'SETTLEMENTS', 'STAFF'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${
                tab === t
                  ? 'bg-[#E2136E] text-white'
                  : 'dp-card text-[var(--dp-muted)] hover:text-[var(--dp-text)]'
              }`}
            >
              {t}
            </button>
          ))}
          <button
            onClick={loadDashboard}
            className="ml-auto px-3 py-2 rounded-xl border border-[var(--dp-border)] text-xs font-semibold flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {tab === 'OVERVIEW' && (
          <div className="grid lg:grid-cols-3 gap-6">
            {/* Customer Payments Table */}
            <div className="lg:col-span-2 dp-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm">Customer Payments & Verification</h2>
                <div className="flex gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--dp-muted)]" />
                    <input
                      placeholder="Search Ref or customer..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-8 pr-3 py-1.5 rounded-lg border border-[var(--dp-border)] bg-transparent text-xs"
                    />
                  </div>
                  <button
                    onClick={downloadCsvReport}
                    className="px-3 py-1.5 rounded-lg border border-[#E2136E] text-[#E2136E] text-xs font-bold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV Report
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--dp-border)] text-left text-[var(--dp-muted)]">
                      <th className="py-2">Reference</th>
                      <th className="py-2">Customer</th>
                      <th className="py-2">Gross</th>
                      <th className="py-2">MDR Fee</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--dp-border)]">
                    {filteredTxns.map((tx: any) => (
                      <tr key={tx.transaction_id}>
                        <td className="py-2.5 font-mono">{tx.reference_no}</td>
                        <td className="py-2.5">
                          <div className="font-semibold">{tx.customer_name || 'Customer'}</div>
                          <div className="text-[10px] text-[var(--dp-muted)]">{tx.customer_phone}</div>
                        </td>
                        <td className="py-2.5 font-bold text-emerald-600 tabular-nums">
                          {formatMoney(tx.amount)}
                        </td>
                        <td className="py-2.5 tabular-nums">{formatMoney(tx.fee)}</td>
                        <td className="py-2.5 font-bold">{tx.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Merchant Notifications & Profile */}
            <div className="space-y-4">
              <div className="dp-card p-4 space-y-2.5">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-[#E2136E]" /> Merchant Notifications
                </div>
                {notifications.map((n) => (
                  <div key={n.notification_id} className="p-2.5 rounded-xl bg-black/5 text-xs">
                    <div className="font-bold">{n.title}</div>
                    <div className="text-[11px] text-[var(--dp-muted)]">{n.body}</div>
                  </div>
                ))}
              </div>

              <form onSubmit={updateBizProfile} className="dp-card p-4 space-y-2.5">
                <div className="text-xs font-bold">Business Profile Settings</div>
                <input
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
                <input
                  value={bizCat}
                  onChange={(e) => setBizCat(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                />
                <button className="w-full py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                  Update Business Profile
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === 'QR' && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="dp-card p-5 space-y-4">
              <h2 className="font-bold text-sm flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#E2136E]" /> Generate HMAC-Signed Merchant QR
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => generateMerchantQr('MERCHANT_STATIC')}
                  className="py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold"
                >
                  Generate Static Store QR
                </button>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    placeholder="BDT"
                    value={qrAmount}
                    onChange={(e) => setQrAmount(e.target.value)}
                    className="w-24 px-2.5 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                  />
                  <button
                    onClick={() => generateMerchantQr('MERCHANT_DYNAMIC')}
                    className="flex-1 py-2 rounded-xl border border-[#E2136E] text-[#E2136E] text-xs font-bold"
                  >
                    Dynamic QR
                  </button>
                </div>
              </div>

              {generatedQr && (
                <div className="p-4 rounded-xl bg-[var(--dp-primary-soft)] flex flex-col items-center gap-3">
                  <div className="p-4 bg-white rounded-2xl shadow">
                    <QRCodeSVG value={generatedQr.qrToken} size={190} />
                  </div>
                  <div className="text-xs font-bold">
                    {generatedQr.displayName} ({generatedQr.qrType})
                  </div>
                  <button
                    onClick={() => navigator.clipboard?.writeText(generatedQr.qrToken)}
                    className="px-3 py-1.5 rounded-lg bg-white text-[#E2136E] text-xs font-bold flex items-center gap-1 shadow-sm"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy QR Token for Customer Test
                  </button>
                </div>
              )}
            </div>

            <div className="dp-card p-5 space-y-3">
              <h3 className="font-bold text-sm">Generated Merchant QR History</h3>
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {qrCodes.map((q: any) => (
                  <div key={q.qr_id} className="py-2 flex justify-between">
                    <div>
                      <div className="font-bold">{q.qr_type}</div>
                      <div className="text-[10px] text-[var(--dp-muted)]">
                        {new Date(q.created_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold tabular-nums">
                        {q.amount ? formatMoney(q.amount) : 'Any Amount'}
                      </div>
                      <div className="text-[10px]">{q.is_used ? 'USED' : 'ACTIVE'}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'REFUNDS' && (
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-sm">Customer Refund Requests</h2>
            {refunds.length === 0 ? (
              <p className="text-xs text-[var(--dp-muted)]">No refund requests found.</p>
            ) : (
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {refunds.map((r) => (
                  <div key={r.refund_id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-bold font-mono">{r.reference_no}</div>
                      <div className="text-[var(--dp-muted)]">Reason: {r.reason}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold tabular-nums">{formatMoney(r.amount)}</span>
                      {r.status === 'REQUESTED' ? (
                        <button
                          onClick={() => approveRefund(r.refund_id)}
                          className="px-3 py-1.5 rounded-lg bg-[#E2136E] text-white font-bold"
                        >
                          Approve Refund
                        </button>
                      ) : (
                        <span className="font-bold text-emerald-600">{r.status}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'SETTLEMENTS' && (
          <div className="grid md:grid-cols-2 gap-6">
            <form onSubmit={requestSettlement} className="dp-card p-5 space-y-3">
              <h2 className="font-bold text-sm flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-[#E2136E]" /> Request Bank Settlement
              </h2>
              {bankAccounts.length === 0 ? (
                <p className="text-xs text-[var(--dp-muted)]">
                  Link a bank account in the Customer App (/app/actions/add-money) first to request
                  settlements.
                </p>
              ) : (
                <>
                  <select
                    value={settleBankId}
                    onChange={(e) => setSettleBankId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.account_id} value={b.account_id}>
                        {b.bank_name} • {b.account_number}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="100"
                    step="0.01"
                    required
                    placeholder="Settlement Amount (BDT)"
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm font-bold"
                  />
                  <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                    Submit Settlement Request
                  </button>
                </>
              )}
            </form>

            <div className="dp-card p-5 space-y-3">
              <h3 className="font-bold text-sm">Settlement History</h3>
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {settlements.map((s: any) => (
                  <div key={s.settlement_id} className="py-2.5 flex justify-between">
                    <div>
                      <div className="font-bold">{s.bank_name} • {s.account_number}</div>
                      <div className="text-[10px] text-[var(--dp-muted)]">
                        {new Date(s.requested_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold tabular-nums">{formatMoney(s.net_amount)}</div>
                      <div className="text-[10px] font-bold text-[#E2136E]">{s.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'STAFF' && (
          <div className="grid md:grid-cols-2 gap-6">
            <form onSubmit={addStaff} className="dp-card p-5 space-y-3">
              <h2 className="font-bold text-sm flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-[#E2136E]" /> Add Merchant Staff
              </h2>
              <input
                required
                placeholder="Staff Registered Phone (017XXXXXXXX)"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
              />
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as any)}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
              >
                <option value="CASHIER">CASHIER</option>
                <option value="MANAGER">MANAGER</option>
                <option value="VIEWER">VIEWER</option>
              </select>
              <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold">
                Assign Staff Access
              </button>
            </form>

            <div className="dp-card p-5 space-y-3">
              <h3 className="font-bold text-sm">Active Staff Members</h3>
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {staff.map((st: any) => (
                  <div key={st.staff_id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-bold">{st.full_name}</div>
                      <div className="text-[10px] text-[var(--dp-muted)]">
                        {st.phone_number} • {st.staff_role}
                      </div>
                    </div>
                    <button
                      onClick={() => removeStaff(st.staff_id)}
                      className="p-1.5 text-red-500 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
