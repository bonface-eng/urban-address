import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const STAFF_ID = '11111111-1111-4111-8111-111111111111';

const mocks = vi.hoisted(() => ({
  resolveStaffIdentity: vi.fn(),
  assertStaffAccessAllowed: vi.fn(),
  getStoredPinCredentials: vi.fn(),
  verifyPinHashDetailed: vi.fn(),
  rpc: vi.fn(),
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  auditAdd: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('@/lib/staff-identity', () => ({
  resolveStaffIdentity: (...args: unknown[]) => mocks.resolveStaffIdentity(...args),
  assertStaffAccessAllowed: (...args: unknown[]) => mocks.assertStaffAccessAllowed(...args),
  getStoredPinCredentials: (...args: unknown[]) => mocks.getStoredPinCredentials(...args),
}));

vi.mock('@/lib/admin-auth', () => ({
  verifyPinHashDetailed: (...args: unknown[]) => mocks.verifyPinHashDetailed(...args),
}));

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => ({
    rpc: mocks.rpc,
    auth: { admin: { generateLink: mocks.generateLink } },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: mocks.maybeSingle }),
      }),
    }),
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      verifyOtp: mocks.verifyOtp,
      signOut: mocks.signOut,
    },
  }),
}));

vi.mock('@/lib/db/admin', () => ({
  getDbAdmin: () => ({
    collection: () => ({ add: mocks.auditAdd }),
  }),
}));

import { POST } from './route';

function makeRequest(body: Record<string, unknown> = {}) {
  return new Request('https://urban.example.com/api/auth/pin', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.10',
    },
    body: JSON.stringify({ identifier: 'cashier@example.com', pin: '1234', deviceId: 'terminal-001', ...body }),
  }) as NextRequest;
}

describe('POST /api/auth/pin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveStaffIdentity.mockResolvedValue({
      supabaseId: STAFF_ID,
      uid: 'legacy-cashier-id',
      firebaseId: 'legacy-cashier-id',
      email: 'cashier@example.com',
      displayName: 'Casey Cashier',
      role: 'CASHIER',
      accountType: 'STAFF',
      approvalStatus: 'approved',
      status: 'active',
      disabled: false,
    });
    mocks.assertStaffAccessAllowed.mockImplementation(() => undefined);
    mocks.getStoredPinCredentials.mockResolvedValue([{ salt: 'salt', hash: 'hash', source: 'staff_pins', uid: STAFF_ID }]);
    mocks.verifyPinHashDetailed.mockReturnValue({ valid: true, pepperId: 'active' });
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === 'consume_staff_pin_login_attempt'
        ? [{ allowed: true, retry_after_seconds: 0, attempts_remaining: 4 }]
        : null,
      error: null,
    }));
    mocks.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: 'one-time-hash' }, user: { id: STAFF_ID } },
      error: null,
    });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.verifyOtp.mockResolvedValue({
      data: { user: { id: STAFF_ID }, session: { access_token: 'session-access', refresh_token: 'session-refresh' } },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({
      data: { role: 'CASHIER', email: 'cashier@example.com', is_super_admin: false, assigned_units: ['LOUNGE'] },
      error: null,
    });
    mocks.auditAdd.mockResolvedValue(undefined);
  });

  it('verifies a staff PIN without an existing authorization header and creates a Supabase session', async () => {
    const response = await POST(makeRequest());
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({ success: true, redirectTo: '/lounge' });
    expect(mocks.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'cashier@example.com' });
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'one-time-hash', type: 'magiclink' });
    expect(mocks.auditAdd).toHaveBeenCalledOnce();
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('does not create a session for an incorrect PIN', async () => {
    mocks.verifyPinHashDetailed.mockReturnValue({ valid: false, pepperId: null });
    const response = await POST(makeRequest({ pin: '9999' }));

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Staff ID or PIN is incorrect.' });
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });

  it('does not issue a session if Supabase returns a different user identity', async () => {
    mocks.verifyOtp.mockResolvedValue({
      data: { user: { id: '22222222-2222-4222-8222-222222222222' }, session: { access_token: 'wrong', refresh_token: 'wrong' } },
      error: null,
    });
    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });

  it('does not issue a session when Supabase magic-link generation returns a mismatched user', async () => {
    mocks.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: 'one-time-hash' }, user: { id: '22222222-2222-4222-8222-222222222222' } },
      error: null,
    });
    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });

  it('blocks requests when the durable database limiter denies an attempt', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ allowed: false, retry_after_seconds: 420, attempts_remaining: 0 }],
      error: null,
    });
    const response = await POST(makeRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('420');
    expect(mocks.resolveStaffIdentity).not.toHaveBeenCalled();
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it('does not authenticate disabled or unapproved staff', async () => {
    mocks.assertStaffAccessAllowed.mockImplementation(() => { throw new Error('ACCOUNT_DISABLED'); });
    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Staff ID or PIN is incorrect, or the account is unavailable.' });
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it('fails closed when the durable limiter database function is unavailable', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'function missing' } });
    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(mocks.resolveStaffIdentity).not.toHaveBeenCalled();
  });

  it('rejects malformed PIN input before database access', async () => {
    const response = await POST(makeRequest({ pin: '12a4' }));
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
