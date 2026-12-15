import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from './config';
import { validateServerSupabaseEnv } from '@/lib/env';

let adminClient: SupabaseClient | null = null;

/**
 * Server-only Supabase Admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Bypasses RLS — never import or execute in Client Components.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('[SUPABASE_ADMIN] Service role client cannot be used in the browser.');
  }
  if (adminClient) return adminClient;

  if (!process.env.VITEST) {
    validateServerSupabaseEnv();
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!serviceKey) {
    throw new Error('[SUPABASE_ADMIN] Missing SUPABASE_SERVICE_ROLE_KEY.');
  }

  adminClient = createClient(SUPABASE_URL, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return adminClient;
}

export const getSupabaseServiceRoleClient = getSupabaseAdminClient;
