'use client';

import { useMemo } from 'react';
import { useSupabase } from './provider';

/**
 * Tracks the Supabase Auth session via supabase.auth.onAuthStateChange.
 * Return value is memoised to avoid re-render loops in consumers.
 */
export function useUser() {
  const { user, authLoading: loading, refreshAuth } = useSupabase();
  return useMemo(() => ({ user, loading, refreshAuth }), [user, loading, refreshAuth]);
}
