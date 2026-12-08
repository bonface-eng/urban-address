import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getAdminClient: vi.fn(),
  notifyPrimary: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: mocks.createServerClient,
  getSupabaseAdminClient: mocks.getAdminClient,
}));
vi.mock('@/lib/staff-notifications', () => ({ notifyPrimaryStaffRequest: mocks.notifyPrimary }));

import { POST } from './route';

const basePayload = {
  fullName: 'Jane Doe',
  email: 'jane@example.com',
  password: 'StrongPass123!',
  confirmPassword: 'StrongPass123!',
  acceptTerms: true,
};

function makeRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as NextRequest;
}

function makeAdminClient(profile: Record<string, unknown> | null) {
  const read = {
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
  };
  const write = { eq: vi.fn().mockResolvedValue({ error: null }) };
  return {
    from: vi.fn(() => ({
      select: vi.fn(() => read),
      update: vi.fn(() => write),
      insert: vi.fn().mockResolvedValue({ error: null }),
    })),
  };
}

describe('POST /api/auth/signup duplicate handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.notifyPrimary.mockResolvedValue(true);
  });

  it('returns a handled conflict for an existing client signup without another auth user', async () => {
    const supabase = {
      auth: {
        signUp: vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: { code: 'user_already_exists', message: 'User already registered' } }),
        signInWithPassword: vi.fn(),
      },
    };
    mocks.createServerClient.mockResolvedValue(supabase);

    const response = await POST(makeRequest(basePayload));
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.code).toBe('ACCOUNT_EXISTS');
    expect(payload.signInUrl).toBe('/login');
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  it('reports an Auth trigger/database failure as a handled service error', async () => {
    mocks.createServerClient.mockResolvedValue({
      auth: {
        signUp: vi.fn().mockResolvedValue({
          data: { user: null, session: null },
          error: { code: 'unexpected_failure', message: 'Database error saving new user' },
        }),
      },
    });

    const response = await POST(makeRequest(basePayload));
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.error).toContain('safely create your account');
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  it('lets an existing CLIENT request staff access after verifying their password', async () => {
    const supabase = {
      auth: {
        signUp: vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: { code: 'user_already_exists', message: 'User already registered' } }),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user: { id: 'existing-user', email: 'jane@example.com' } }, error: null }),
      },
      rpc: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }),
    };
    const admin = makeAdminClient({
      id: 'existing-user', email: 'jane@example.com', display_name: 'Jane Doe', role: 'CLIENT',
      account_type: 'CLIENT', approval_status: 'approved', status: 'active', disabled: false,
    });
    mocks.createServerClient.mockResolvedValue(supabase);
    mocks.getAdminClient.mockReturnValue(admin);

    const response = await POST(makeRequest({
      ...basePayload,
      accountType: 'STAFF',
      phoneNumber: '0712345678',
      requestedRole: 'MANAGER',
      requestedUnits: ['LOUNGE', 'STORE'],
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.approvalStatus).toBe('pending');
    expect(payload.user.id).toBe('existing-user');
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith('request_staff_access', {
      requested_role: 'MANAGER', requested_units: ['LOUNGE', 'STORE'],
    });
    expect(mocks.notifyPrimary).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'existing-user', requestedRole: 'MANAGER', phoneNumber: '+254712345678',
    }));
  });

  it('reports the existing pending state without creating a second approval request', async () => {
    const supabase = {
      auth: {
        signUp: vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: { code: 'user_already_exists', message: 'User already registered' } }),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user: { id: 'pending-user', email: 'jane@example.com' } }, error: null }),
      },
      rpc: vi.fn(),
    };
    mocks.createServerClient.mockResolvedValue(supabase);
    mocks.getAdminClient.mockReturnValue(makeAdminClient({
      id: 'pending-user', email: 'jane@example.com', display_name: 'Jane Doe', role: 'CLIENT',
      account_type: 'STAFF', approval_status: 'pending', status: 'active', disabled: false,
    }));

    const response = await POST(makeRequest({
      ...basePayload,
      accountType: 'STAFF', phoneNumber: '0712345678', requestedRole: 'ATTENDANT', requestedUnits: ['CARWASH'],
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.approvalStatus).toBe('pending');
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.notifyPrimary).not.toHaveBeenCalled();
  });

  it('does not upgrade an existing account when its password is incorrect', async () => {
    const supabase = {
      auth: {
        signUp: vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: { code: 'user_already_exists', message: 'User already registered' } }),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user: null }, error: { code: 'invalid_credentials', message: 'Invalid credentials' } }),
      },
    };
    mocks.createServerClient.mockResolvedValue(supabase);

    const response = await POST(makeRequest({
      ...basePayload,
      accountType: 'STAFF', phoneNumber: '0712345678', requestedRole: 'ADMIN', requestedUnits: ['STORE'],
    }));

    expect(response.status).toBe(409);
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1);
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });
});
