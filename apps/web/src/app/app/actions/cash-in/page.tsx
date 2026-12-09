'use client';

import React, { useEffect, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

export default function CashInLocatorPage() {
  const { profile } = useApp();
  const [location, setLocation] = useState('');
  const [agentCode, setAgentCode] = useState('');
  const [agents, setAgents] = useState<any[]>([]);

  const searchAgents = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const params = new URLSearchParams();
    if (location) params.set('location', location);
    if (agentCode) params.set('agentCode', agentCode);
    const res = await apiFetch<{ items: any[] }>(`/agents/nearby?${params.toString()}`);
    setAgents(res.items || []);
  };

  useEffect(() => {
    searchAgents();
  }, []);

  return (
    <MobileShell title="Cash In via Agent" showBack>
      <div className="space-y-4">
        <div className="dp-card p-4 bg-[var(--dp-primary-soft)] space-y-1.5">
          <div className="text-xs font-bold text-[var(--dp-primary)]">How Cash-In Works</div>
          <p className="text-xs text-[var(--dp-muted)]">
            Visit any verified DeroPay Agent below, share your registered phone number{' '}
            <strong className="text-[var(--dp-text)]">{profile?.user.phone_number}</strong>, and
            hand over cash. Cash-In is <strong>free (৳0.00 fee)</strong> and posts instantly to
            the ledger.
          </p>
        </div>

        <form onSubmit={searchAgents} className="dp-card p-4 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <input
              placeholder="Location (e.g. Dhanmondi)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
            />
            <input
              placeholder="Agent Code (AGT-...)"
              value={agentCode}
              onChange={(e) => setAgentCode(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--dp-border)] bg-transparent text-xs"
            />
          </div>
          <button className="w-full py-2.5 rounded-xl bg-[#E2136E] text-white text-xs font-bold flex items-center justify-center gap-1.5">
            <Search className="w-3.5 h-3.5" /> Find Authorized Agents
          </button>
        </form>

        <div className="space-y-2.5">
          {agents.map((a) => (
            <div key={a.agent_id} className="dp-card p-3.5 flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="text-sm font-bold">{a.agent_name}</div>
                <div className="text-xs font-mono text-[var(--dp-primary)] font-semibold">
                  Code: {a.agent_code} • {a.phone_number}
                </div>
                <div className="text-xs text-[var(--dp-muted)] flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>{a.address_line || a.location}</span>
                </div>
                {a.operating_hours && (
                  <div className="text-[11px] text-[var(--dp-muted)]">Hours: {a.operating_hours}</div>
                )}
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                VERIFIED
              </span>
            </div>
          ))}
        </div>
      </div>
    </MobileShell>
  );
}
