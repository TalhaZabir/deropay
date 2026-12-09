'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { formatMinorUnits } from '@deropay/shared';
import { apiFetch, clearStoredTokens, getStoredTokens } from '@/lib/api';
import { Locale, translations } from '@/lib/i18n';

export interface ProfileData {
  user: {
    user_id: string;
    full_name: string;
    phone_number: string;
    email: string | null;
    date_of_birth: string | null;
    status: string;
    kyc_tier: string;
    profile_image_url: string | null;
  };
  preferences: {
    language: Locale;
    theme: 'light' | 'dark';
    hide_balance_by_default: boolean;
    biometric_enabled: boolean;
  } | null;
  notificationPreferences: {
    push_enabled: boolean;
    sms_enabled: boolean;
    email_enabled: boolean;
    txn_alerts: boolean;
    security_alerts: boolean;
    promo_alerts: boolean;
  } | null;
  wallets: Array<{
    wallet_id: string;
    balance: string;
    currency: string;
    status: string;
    created_at: string;
  }>;
  merchant: {
    merchant_id: string;
    business_name: string;
    category: string;
    merchant_code: string;
    verification_status: string;
    settlement_model: string;
  } | null;
  agent: {
    agent_id: string;
    agent_code: string;
    location: string;
    verification_status: string;
    daily_limit: string;
  } | null;
  admin: {
    admin_id: string;
    role_name: string;
    department: string;
  } | null;
}

interface AppContextValue {
  profile: ProfileData | null;
  loading: boolean;
  locale: Locale;
  theme: 'light' | 'dark';
  unreadCount: number;
  t: (key: string) => string;
  formatMoney: (minorUnits: string | number | bigint, currency?: string) => string;
  refreshProfile: () => Promise<void>;
  setLocale: (loc: Locale) => void;
  toggleTheme: () => void;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [locale, setLocaleState] = useState<Locale>('en');
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [unreadCount, setUnreadCount] = useState(0);

  const applyTheme = useCallback((nextTheme: 'light' | 'dark') => {
    setThemeState(nextTheme);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      localStorage.setItem('dp_theme', nextTheme);
    }
  }, []);

  const setLocale = useCallback((loc: Locale) => {
    setLocaleState(loc);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('dp_locale', loc);
    }
    if (getStoredTokens().accessToken) {
      apiFetch('/users/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ language: loc }),
      }).catch(() => {});
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next = theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    if (getStoredTokens().accessToken) {
      apiFetch('/users/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  }, [theme, applyTheme]);

  const refreshProfile = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      const [me, notifs] = await Promise.all([
        apiFetch<ProfileData>('/users/me'),
        apiFetch<{ unreadCount: number }>('/notifications?limit=1'),
      ]);
      setProfile(me);
      setUnreadCount(notifs.unreadCount || 0);
      if (me.preferences?.language) setLocaleState(me.preferences.language);
      if (me.preferences?.theme) applyTheme(me.preferences.theme);
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    const savedTheme = (localStorage.getItem('dp_theme') as 'light' | 'dark') || 'light';
    const savedLocale = (localStorage.getItem('dp_locale') as Locale) || 'en';
    applyTheme(savedTheme);
    setLocaleState(savedLocale);
    refreshProfile();
  }, [applyTheme, refreshProfile]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearStoredTokens();
    setProfile(null);
  }, []);

  const t = useCallback(
    (key: string) => translations[locale]?.[key] || translations.en[key] || key,
    [locale],
  );

  const formatMoney = useCallback(
    (minorUnits: string | number | bigint, currency = 'BDT') =>
      formatMinorUnits(minorUnits, currency, locale),
    [locale],
  );

  return (
    <AppContext.Provider
      value={{
        profile,
        loading,
        locale,
        theme,
        unreadCount,
        t,
        formatMoney,
        refreshProfile,
        setLocale,
        toggleTheme,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
