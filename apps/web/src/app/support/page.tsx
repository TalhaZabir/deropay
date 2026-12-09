'use client';

import React, { useEffect, useState } from 'react';
import { HeadphonesIcon, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { PortalShell } from '@/components/PortalShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

export default function SupportDeskPage() {
  const { profile } = useApp();
  const [tickets, setTickets] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<any>(null);
  const [replyText, setReplyText] = useState('');
  const [nextStatus, setNextStatus] = useState<'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED'>('WAITING_USER');
  const [message, setMessage] = useState('');

  const loadData = async () => {
    try {
      const [t, d] = await Promise.all([
        apiFetch<{ items: any[] }>('/support/tickets'),
        apiFetch<{ items: any[] }>('/disputes'),
      ]);
      setTickets(t.items || []);
      setDisputes(d.items || []);
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    if (profile) loadData();
  }, [profile]);

  const openThread = async (ticketId: string) => {
    const res = await apiFetch(`/support/tickets/${ticketId}`);
    setSelectedTicket(res);
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    await apiFetch(`/support/tickets/${selectedTicket.ticket.ticket_id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message: replyText, status: nextStatus }),
    });
    setReplyText('');
    setMessage('Response sent!');
    await Promise.all([openThread(selectedTicket.ticket.ticket_id), loadData()]);
  };

  const resolveDispute = async (
    disputeId: string,
    status: 'RESOLVED_REFUND' | 'RESOLVED_REJECTED' | 'CLOSED',
  ) => {
    await apiFetch(`/disputes/${disputeId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ status, resolutionNotes: `Marked ${status} by Support Desk` }),
    });
    setMessage(`Dispute ${disputeId.slice(0, 8)} updated to ${status}.`);
    loadData();
  };

  return (
    <PortalShell
      title="Customer Support & Dispute Resolution Desk"
      subtitle="Restricted interface for customer complaints, tickets, and transaction disputes"
    >
      <div className="space-y-6">
        {message && (
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">
            {message}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          {/* Tickets Queue */}
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-sm flex items-center gap-1.5">
              <HeadphonesIcon className="w-4 h-4 text-[#E2136E]" /> Support Tickets ({tickets.length})
            </h2>
            {tickets.length === 0 ? (
              <p className="text-xs text-[var(--dp-muted)]">No open tickets.</p>
            ) : (
              <div className="divide-y divide-[var(--dp-border)] text-xs">
                {tickets.map((t) => (
                  <button
                    key={t.ticket_id}
                    onClick={() => openThread(t.ticket_id)}
                    className="w-full text-left py-2.5 hover:bg-black/5 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-bold">{t.subject}</div>
                      <div className="text-[10px] text-[var(--dp-muted)]">
                        {t.ticket_no} • {t.full_name || 'Customer'} ({t.phone_number || ''})
                      </div>
                    </div>
                    <span className="font-bold text-[#E2136E]">{t.status}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ticket Thread */}
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-sm flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-[#E2136E]" /> Ticket Conversation
            </h2>
            {!selectedTicket ? (
              <p className="text-xs text-[var(--dp-muted)]">Select a ticket to inspect messages and reply.</p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-bold">
                  {selectedTicket.ticket.subject} ({selectedTicket.ticket.ticket_no})
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {selectedTicket.messages.map((m: any) => (
                    <div
                      key={m.message_id}
                      className={`p-2.5 rounded-xl text-xs ${
                        m.sender_type === 'SUPPORT_AGENT'
                          ? 'bg-[var(--dp-primary-soft)] ml-6'
                          : 'bg-black/5 mr-6'
                      }`}
                    >
                      <div className="font-bold text-[10px] text-[var(--dp-muted)]">
                        {m.sender_type} • {new Date(m.created_at).toLocaleString()}
                      </div>
                      <div className="mt-0.5">{m.message_body}</div>
                    </div>
                  ))}
                </div>
                <form onSubmit={sendReply} className="space-y-2 pt-2 border-t border-[var(--dp-border)]">
                  <textarea
                    rows={2}
                    required
                    placeholder="Write support response..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as any)}
                      className="px-2.5 py-2 rounded-xl border border-[var(--dp-border)] bg-[var(--dp-surface)] text-xs"
                    >
                      <option value="WAITING_USER">WAITING_USER</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                    </select>
                    <button className="flex-1 py-2 rounded-xl bg-[#E2136E] text-white text-xs font-bold flex items-center justify-center gap-1">
                      <Send className="w-3.5 h-3.5" /> Send Reply
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Disputes */}
        <div className="dp-card p-5 space-y-3">
          <h2 className="font-bold text-sm flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-600" /> Transaction Disputes ({disputes.length})
          </h2>
          {disputes.length === 0 ? (
            <p className="text-xs text-[var(--dp-muted)]">No transaction disputes open.</p>
          ) : (
            <div className="divide-y divide-[var(--dp-border)] text-xs">
              {disputes.map((d) => (
                <div key={d.dispute_id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-bold font-mono">{d.reference_no} — {d.reason_code}</div>
                    <div className="text-[var(--dp-muted)]">{d.description}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{d.status}</span>
                    {d.status === 'OPEN' && (
                      <>
                        <button
                          onClick={() => resolveDispute(d.dispute_id, 'RESOLVED_REFUND')}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold"
                        >
                          Approve Refund
                        </button>
                        <button
                          onClick={() => resolveDispute(d.dispute_id, 'RESOLVED_REJECTED')}
                          className="px-2.5 py-1 rounded border border-red-300 text-red-600 font-bold"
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
      </div>
    </PortalShell>
  );
}
