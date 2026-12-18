import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { storePinCredential } from './staff-pin-store';
import type { StaffIdentity } from './staff-identity';

const identity: StaffIdentity = {
  supabaseId: '11111111-1111-4111-8111-111111111111',
  uid: 'legacy-staff-id',
  firebaseId: 'legacy-staff-id',
  email: 'staff@example.com',
  displayName: 'Test Staff',
  role: 'CASHIER',
  accountType: 'STAFF',
  approvalStatus: 'approved',
  status: 'active',
  disabled: false,
};

function makeSupabase(writeError: string | null = null) {
  const rpc = vi.fn(async () => ({ error: writeError ? { message: writeError } : null }));
  const update = vi.fn(() => ({
    in: vi.fn(async () => ({ error: writeError ? { message: writeError } : null })),
    eq: vi.fn(async () => ({ error: writeError ? { message: writeError } : null })),
  }));
  const from = vi.fn(() => ({ update }));
  return { rpc, from };
}

describe('storePinCredential', () => {
  it('uses the canonical Supabase RPC for PIN creation and does not fall back to direct table writes', async () => {
    const supabase = makeSupabase();
    const result = await storePinCredential(
      supabase as unknown as SupabaseClient,
      identity,
      { salt: '0123456789abcdef0123456789abcdef', hash: 'a'.repeat(128) },
      { logTag: '[TEST]', uidLabel: '1111...1111' }
    );

    expect(result).toEqual({ success: true, rpcUsed: true });
    expect(supabase.rpc).toHaveBeenCalledWith('set_staff_pin_credential', {
      p_uid: identity.supabaseId,
      p_salt: '0123456789abcdef0123456789abcdef',
      p_hash: 'a'.repeat(128),
      p_algorithm: 'scrypt',
      p_credential_version: 1,
      p_updated_by: '1111...1111',
    });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('fails closed when the canonical PIN RPC rejects a write', async () => {
    const supabase = makeSupabase('permission denied');
    const result = await storePinCredential(
      supabase as unknown as SupabaseClient,
      identity,
      { salt: '0123456789abcdef0123456789abcdef', hash: 'a'.repeat(128) },
      { logTag: '[TEST]', uidLabel: '1111...1111' }
    );

    expect(result.success).toBe(false);
    expect(result.error).toContain('Could not save the PIN');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('clears compatibility copies before invoking the canonical clear RPC', async () => {
    const supabase = makeSupabase();
    const result = await storePinCredential(
      supabase as unknown as SupabaseClient,
      identity,
      null,
      { logTag: '[TEST]', uidLabel: '1111...1111' }
    );

    expect(result).toEqual({ success: true, rpcUsed: true });
    expect(supabase.from).toHaveBeenCalledWith('terminal_device_staff');
    expect(supabase.rpc).toHaveBeenCalledWith('clear_staff_pin_credential', { p_uid: identity.supabaseId });
  });

  it('does not clear the canonical PIN if legacy compatibility cleanup fails', async () => {
    const supabase = makeSupabase('permission denied');
    const result = await storePinCredential(
      supabase as unknown as SupabaseClient,
      identity,
      null,
      { logTag: '[TEST]', uidLabel: '1111...1111' }
    );

    expect(result.success).toBe(false);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
