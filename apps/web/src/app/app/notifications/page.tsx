'use client';

import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { MobileShell } from '@/components/MobileShell';
import { useApp } from '@/context/AppContext';
import { apiFetch } from '@/lib/api';

export default function NotificationsPage() {
  const { refreshProfile } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = async () => {
    const res = await apiFetch<{ items: any[]; unreadCount: number }>('/notifications');
    setItems(res.items || []);
    setUnreadCount(res.unreadCount || 0);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const markRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    await Promise.all([load(), refreshProfile()]);
  };

  const markAll = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' });
    await Promise.all([load(), refreshProfile()]);
  };

  return (
    <MobileShell title="Notifications">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[var(--dp-muted)]">
            {unreadCount} Unread Alerts
          </span>
          <button
            onClick={markAll}
            className="text-xs font-bold text-[#E2136E] flex items-center gap-1"
          >
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        </div>

        <div className="space-y-2">
          {items.length === 0 ? (
            <div className="dp-card p-6 text-center text-xs text-[var(--dp-muted)]">
              No notifications yet.
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.notification_id}
                onClick={() => !n.is_read && markRead(n.notification_id)}
                className={`dp-card p-3.5 cursor-pointer transition-colors ${
                  !n.is_read ? 'border-l-4 border-l-[#E2136E] bg-[var(--dp-primary-soft)]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#E2136E] shrink-0" />
                    <div className="text-xs font-bold">{n.title}</div>
                  </div>
                  <span className="text-[10px] text-[var(--dp-muted)]">{n.channel}</span>
                </div>
                <p className="text-xs text-[var(--dp-muted)] mt-1">{n.body}</p>
                <div className="text-[10px] text-[var(--dp-muted)] mt-1.5">
                  {new Date(n.created_at).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </MobileShell>
  );
}
