'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getAuth, onAuthStateChanged, syncAuthState, type User } from '@/lib/db';
import { DataErrorListener } from '@/components/DataErrorListener';

interface SupabaseContextType {
  /** Browser Supabase client used for data access (RLS-enforced). */
  db: SupabaseClient | null;
  /** Same browser client; exposes `.auth` for the auth helpers in `@/lib/db`. */
  auth: ReturnType<typeof getAuth> | null;
  user: User | null;
  authLoading: boolean;
  refreshAuth: () => Promise<User | null>;
}

const SupabaseContext = createContext<SupabaseContextType>({
  db: null,
  auth: null,
  user: null,
  authLoading: true,
  refreshAuth: async () => null,
});

/**
 * Creates the browser client once on the client side and exposes it through
 * context. During SSR it provides nulls (consumers already guard on that).
 */
export function SupabaseClientProvider({ children }: { children: React.ReactNode }) {
  const clients = useMemo(() => {
    if (typeof window === 'undefined') return { db: null, auth: null };
    const client = getSupabaseBrowserClient();
    return { db: client, auth: getAuth(client) };
  }, []);
  const [authState, setAuthState] = useState<{ user: User | null; loading: boolean }>(() => ({
    user: null,
    loading: Boolean(clients.auth),
  }));

  useEffect(() => {
    if (!clients.auth) return;
    return onAuthStateChanged(clients.auth, (user) => {
      setAuthState((previous) => {
        if (!previous.loading && previous.user?.uid === user?.uid) return previous;
        return { user, loading: false };
      });
    });
  }, [clients.auth]);

  const refreshAuth = useCallback(async () => {
    if (!clients.auth) return null;
    const user = await syncAuthState(clients.auth);
    setAuthState({ user, loading: false });
    return user;
  }, [clients.auth]);

  const services = useMemo<SupabaseContextType>(() => ({
    ...clients,
    user: authState.user,
    authLoading: authState.loading,
    refreshAuth,
  }), [clients, authState, refreshAuth]);

  return (
    <SupabaseContext.Provider value={services}>
      <DataErrorListener />
      {children}
    </SupabaseContext.Provider>
  );
}

export function useSupabase() {
  return useContext(SupabaseContext);
}

export function useDb() {
  return useSupabase().db;
}

export function useAuth() {
  return useSupabase().auth;
}
