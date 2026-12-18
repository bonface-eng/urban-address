/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles mock untyped Supabase query builders */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { scryptSync } from 'node:crypto';

const SUPABASE_ID = '11111111-1111-4111-8111-111111111111';
const LEGACY_UID = 'legacy-firebase-uid';
const DEVICE_ID = 'terminal-device-001';
const PEPPER = 'current-test-pepper';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(),
  generateLink: vi.fn(),
  getDbAdmin: vi.fn(),
  getSupabaseAdminClient: vi.fn(),
}));

vi.mock('@/lib/db/admin', () => ({
  getDbAdmin: () => mocks.getDbAdmin(),
  firestore: { FieldValue: { increment: vi.fn() } },
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: mocks.getUser,
      verifyOtp: mocks.verifyOtp,
      signOut: mocks.signOut,
    },
  }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mocks.getSupabaseAdminClient(),
}));

import { POST } from './route';

interface TestState {
  profile: any;
  staffPins: any[];
  terminalRows: any[];
  writeError: string | null;
  rateAllowed: boolean;
  rateLimitError: string | null;
  auditCalls: number;
}

function rowsFor(table: string, filters: any[], state: TestState): any[] {
  const matches = (row: any) =>
    filters.every((filter) => {
      const actual = row[filter.c];
      if ('in' in filter) return filter.in.includes(actual);
      return String(actual || '') === String(filter.v);
    });

  if (table === 'profiles') return state.profile ? [state.profile] : [];
  if (table === 'staff_pins') return state.staffPins.filter(matches);
  if (table === 'terminal_device_staff') return state.terminalRows.filter(matches);
  return [];
}

function makeSupabase(state: TestState) {
  const builder = (table: string) => {
    const filters: any[] = [];
    let operation = 'select';
    const b: any = {
      select: () => b,
      eq: (column: string, value: string) => {
        filters.push({ c: column, v: value });
        return b;
      },
      in: (column: string, values: string[]) => {
        filters.push({ c: column, in: values });
        return b;
      },
      limit: () => b,
      maybeSingle: async () => {
        const rows = rowsFor(table, filters, state);
        return { data: rows[0] || null, error: null };
      },
      upsert: async () => ({ error: state.writeError ? { message: state.writeError } : null }),
      update: () => {
        operation = 'update';
        return b;
      },
      delete: () => {
        operation = 'delete';
        return b;
      },
      then: (resolve: any, reject?: any) => {
        if (operation === 'update' || operation === 'delete') {
          return Promise.resolve({ error: state.writeError ? { message: state.writeError } : null }).then(resolve, reject);
        }
        return Promise.resolve({ data: rowsFor(table, filters, state), error: null }).then(resolve, reject);
      },
    };
    return b;
  };

  return {
    from: builder,
    rpc: async (name: string) => {
      if (name === 'consume_staff_pin_login_attempt') {
        return {
          data: [{ allowed: state.rateAllowed, retry_after_seconds: state.rateAllowed ? 0 : 600 }],
          error: state.rateLimitError ? { message: state.rateLimitError } : null,
        };
      }
      if (name === 'clear_staff_pin_login_attempt') return { data: null, error: null };
      return { data: null, error: state.writeError ? { message: state.writeError } : null };
    },
    auth: { admin: { generateLink: mocks.generateLink } },
  };
}

function makeDb(state: TestState) {
  const memberDoc = () => ({
    get: async () => ({ exists: false, data: () => ({}), get: () => undefined }),
    collection: () => ({ doc: () => memberDoc() }),
  });
  return {
    collection: (name: string) => {
      if (name === 'audit_logs') {
        return { add: async () => { state.auditCalls += 1; } };
      }
      return {
        doc: () => (name === 'terminal_devices' ? memberDoc() : {
          get: async () => ({ exists: false, data: () => ({}), get: () => undefined }),
          collection: () => ({ doc: () => memberDoc() }),
        }),
      };
    },
  };
}

function makeRequest(action: string, extra: Record<string, any> = {}) {
  const body = { action, deviceId: DEVICE_ID, targetUid: LEGACY_UID, pin: '1234', ...extra };
  return new Request('http://localhost/api/terminal/pin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as NextRequest;
}

function makeState(): TestState {
  return {
    profile: {
      id: SUPABASE_ID,
      uid: LEGACY_UID,
      firebase_id: LEGACY_UID,
      email: 'cashier@example.com',
      display_name: 'Casey Cashier',
      role: 'CASHIER',
      account_type: 'STAFF',
      approval_status: 'approved',
      status: 'active',
      disabled: false,
    },
    staffPins: [{ uid: SUPABASE_ID, pin_salt: 'salt', pin_hash: scryptSync('1234', 'salt' + PEPPER, 64).toString('hex') }],
    terminalRows: [],
    writeError: null,
    rateAllowed: true,
    rateLimitError: null,
    auditCalls: 0,
  };
}

describe('POST /api/terminal/pin', () => {
  let state: TestState;

  beforeEach(() => {
    process.env.STAFF_PIN_PEPPER = PEPPER;
    process.env.STAFF_PIN_RATE_LIMIT_SECRET = 'test-rate-limit-secret';
    delete process.env.STAFF_PIN_LEGACY_PEPPERS;
    vi.clearAllMocks();
    state = makeState();
    mocks.getUser.mockResolvedValue({ data: { user: { id: SUPABASE_ID, email: 'cashier@example.com' } }, error: null });
    mocks.verifyOtp.mockResolvedValue({
      data: { user: { id: SUPABASE_ID }, session: { access_token: 'access', refresh_token: 'refresh' } },
      error: null,
    });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: 'one-time-token-hash' }, user: { id: SUPABASE_ID } },
      error: null,
    });
    mocks.getSupabaseAdminClient.mockImplementation(() => makeSupabase(state));
    mocks.getDbAdmin.mockImplementation(() => makeDb(state));
  });

  it('authenticates with the Supabase cookie and exchanges a valid PIN for a Supabase session', async () => {
    const response = await POST(makeRequest('verify-pin'));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toMatchObject({ success: true, user: { id: SUPABASE_ID, role: 'CASHIER' } });
    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(mocks.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'cashier@example.com' });
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'one-time-token-hash', type: 'magiclink' });
    expect(state.auditCalls).toBe(1);
  });

  it('accepts a PIN hashed with a configured legacy pepper', async () => {
    state.staffPins = [{
      uid: SUPABASE_ID,
      pin_salt: 'legacy-salt',
      pin_hash: scryptSync('1234', 'legacy-salt' + 'old-pepper', 64).toString('hex'),
    }];
    process.env.STAFF_PIN_LEGACY_PEPPERS = 'old-pepper';
    expect((await POST(makeRequest('verify-pin'))).status).toBe(200);
  });

  it('does not let a stale terminal compatibility PIN override the canonical PIN', async () => {
    state.staffPins = [{
      uid: SUPABASE_ID,
      pin_salt: 'new-salt',
      pin_hash: scryptSync('5678', 'new-salt' + PEPPER, 64).toString('hex'),
    }];
    state.terminalRows = [{
      uid: SUPABASE_ID,
      device_id: DEVICE_ID,
      pin_salt: 'old-salt',
      pin_hash: scryptSync('1234', 'old-salt' + PEPPER, 64).toString('hex'),
    }];

    expect((await POST(makeRequest('verify-pin', { pin: '1234' }))).status).toBe(401);
    expect((await POST(makeRequest('verify-pin', { pin: '5678' }))).status).toBe(200);
  });

  it('blocks PIN guesses when the durable Supabase rate limiter denies the attempt', async () => {
    state.rateAllowed = false;
    const response = await POST(makeRequest('verify-pin'));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('600');
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it('does not accept a Firebase Bearer token as a substitute for a Supabase Auth session', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'No Supabase session' } });
    const request = new Request('http://localhost/api/terminal/pin', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer firebase-token-is-not-a-supabase-session',
      },
      body: JSON.stringify({ action: 'set-own-pin', pin: '5678' }),
    }) as NextRequest;

    expect((await POST(request)).status).toBe(401);
  });

  it('fails closed when the durable Supabase rate limiter is unavailable', async () => {
    state.rateLimitError = 'RPC unavailable';
    const response = await POST(makeRequest('verify-pin'));
    expect(response.status).toBe(503);
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it('rejects an incorrect PIN without creating a Supabase session', async () => {
    const response = await POST(makeRequest('verify-pin', { pin: '9999' }));
    expect(response.status).toBe(401);
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
    expect(state.auditCalls).toBe(0);
  });

  it('reports a missing PIN instead of treating it as invalid', async () => {
    state.staffPins = [];
    expect((await POST(makeRequest('verify-pin'))).status).toBe(409);
  });

  it('does not report success when the canonical Supabase PIN write fails', async () => {
    state.writeError = 'permission denied';
    const response = await POST(makeRequest('set-own-pin', { pin: '5678' }));
    expect(response.status).toBe(500);
    expect((await response.json()).success).toBeUndefined();
  });

  it('blocks disabled and unapproved staff', async () => {
    state.profile = { ...state.profile, disabled: true };
    expect((await POST(makeRequest('verify-pin'))).status).toBe(403);
    state.profile = { ...makeState().profile, approval_status: 'pending' };
    expect((await POST(makeRequest('verify-pin'))).status).toBe(403);
  });

  it('fails closed when Supabase Auth does not return the authenticated user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid session' } });
    expect((await POST(makeRequest('set-own-pin', { pin: '5678' }))).status).toBe(401);
  });

  it('fails closed when the Supabase magic-link user does not match the verified staff profile', async () => {
    mocks.generateLink.mockResolvedValue({
      data: { properties: { hashed_token: 'wrong-user-token' }, user: { id: '22222222-2222-4222-8222-222222222222' } },
      error: null,
    });
    expect((await POST(makeRequest('verify-pin'))).status).toBe(503);
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
});
