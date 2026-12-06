import { afterEach, describe, expect, it, vi } from 'vitest';
import { validatePublicSupabaseEnv } from './env';

describe('Supabase environment validation', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('names both required public variables when they are missing', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');

    expect(() => validatePublicSupabaseEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => validatePublicSupabaseEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });
});
