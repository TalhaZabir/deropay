'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, HandCoins, X } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { ReceiptData, ReceiptModal } from '@/components/ReceiptModal';
import { useApp } from '@/context/AppContext';
import { apiFetch, makeIdempotencyKey } from '@/lib/api';

export default function RequestMoneyPage() {
  const { profile, formatMoney, refreshProfile } = useApp();
  const [payerPhone, setPayerPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [requests, setRequests] = useState<any[]>([]);
  const [acceptPin, setAcceptPin] = useState('');
  const [activeAcceptId, setActiveAcceptId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const loadRequests = () => {
    apiFetch<{ items: any[] }>('/transfers/requests')
      .then((res) => setRequests(res.items || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const sendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/transfers/requests', {
        method: 'POST',
        body: JSON.stringify({ payerPhone, amount, note: note || undefined }),
      });
      setPayerPhone('');
      setAmount('');
      setNote('');
      loadRequests();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const acceptRequest = async (requestId: string) => {
    setError('');
    try {
      const res = await apiFetch<ReceiptData>(`/transfers/requests/${requestId}/accept`, {
        method: 'POST',
        idempotencyKey: makeIdempotencyKey('reqacc'),
        body: JSON.stringify({ pin: acceptPin }),
      });
      setReceipt(res);
      setActiveAcceptId(null);
      setAcceptPin('');
      loadRequests();
      await refreshProfile();
    } catch (ex: any) {
      setError(ex.message);
    }
  };

  const rejectRequest = async (requestId: string) => {
    await apiFetch(`/transfers/requests/${requestId}/reject`, { method: 'POST' });
    loadRequests();
  };

  return (
    <MobileShell title="Request Money" showBack>
      <div className="space-y-4">
        <form onSubmit={sendRequest} className="dp-card p-4 space-y-3">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 text-red-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          )}
          <input
            type="tel"
            required
            placeholder="Request from Phone (017XXXXXXXX)"
            value={payerPhone}
            onChange={(e) => setPayerPhone(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-sm"
          />
          <input
            type="number"
            step="0.01"
            min="10"
            required
            placeholder="Amount (BDT)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-base font-bold"
          />
          <input
            placeholder="Note (e.g. Shared lunch bill)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
          />
          <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white font-bold text-sm flex items-center justify-center gap-2">
            <HandCoins className="w-4 h-4" /> Send Money Request
          </button>
        </form>

        <div className="dp-card p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase text-[var(--dp-muted)]">
            Payment Requests ({requests.length})
          </h2>
          <div className="space-y-2.5">
            {requests.map((r) => {
              const amIPayer = r.payer_user_id === profile?.user.user_id;
              return (
                <div key={r.request_id} className="p-3 rounded-xl border border-[var(--dp-border)] space-y-2 text-xs">
                  <div className="flex justify-between">
                    <div>
                      <div className="font-bold">
                        {amIPayer ? `From ${r.requester_name}` : `To ${r.payer_name}`}
                      </div>
                      <div className="text-[11px] text-[var(--dp-muted)]">{r.note || 'No note'}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-[var(--dp-primary)] tabular-nums">
                        {formatMoney(r.amount)}
                      </div>
                      <span className="text-[10px] font-bold">{r.status}</span>
                    </div>
                  </div>

                  {amIPayer && r.status === 'PENDING' && (
                    <div className="space-y-2 pt-1">
                      {activeAcceptId === r.request_id ? (
                        <div className="flex gap-2">
                          <input
                            type="password"
                            maxLength={5}
                            placeholder="5-Digit PIN"
                            value={acceptPin}
                            onChange={(e) => setAcceptPin(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-[var(--dp-border)] bg-transparent font-mono"
                          />
                          <button
                            onClick={() => acceptRequest(r.request_id)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                          >
                            Pay
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <button
                            onClick={() => setActiveAcceptId(r.request_id)}
                            className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center justify-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Accept & Pay
                          </button>
                          <button
                            onClick={() => rejectRequest(r.request_id)}
                            className="flex-1 py-1.5 rounded-lg border border-red-300 text-red-600 font-bold flex items-center justify-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </MobileShell>
  );
}
