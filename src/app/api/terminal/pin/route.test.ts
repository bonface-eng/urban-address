/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles mock untyped Supabase query builders */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { scryptSync } from 'node:crypto';
import { terminalPinAttemptLimiter } from '@/lib/pin-credentials';

const SUPABASE_ID = '11111111-1111-4111-8111-111111111111';
const LEGACY_UID = 'legacy-firebase-uid';
const DEVICE_ID = 'terminal-device-001';
const PEPPER = 'current-test-pepper';

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  createCustomToken: vi.fn(),
  getDbAdmin: vi.fn(),
  getSupabaseAdminClient: vi.fn(),
  auditAdd: vi.fn(),
}));

vi.mock('@/lib/db/admin', () => ({
  getAdminApp: vi.fn(),
  getDbAdmin: () => mocks.getDbAdmin(),
  auth: () => ({
    verifyIdToken: mocks.verifyIdToken,
    createCustomToken: mocks.createCustomToken,
  }),
  firestore: { FieldValue: { increment: vi.fn() } },
}));

vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mocks.getSupabaseAdminClient(),
}));

import { POST } from './route';

interface TestState {
  profile: any;
  staffPins: any[];
  terminalRows: any[];
  legacyPin?: { salt: string; hash: string };
  writeError: string | null;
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
        const rows = rowsFor(table, filters, state).filter((row) =>
          filters.every((filter) => ('in' in filter ? true : String(row[filter.c] || '') === String(filter.v)))
        );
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
  return { from: builder };
}

function makeDb(state: TestState) {
  const memberDoc = () => ({
    get: async () => ({
      exists: Boolean(state.legacyPin),
      data: () => ({}),
      get: (field: string) => {
        if (field === 'pinSalt') return state.legacyPin?.salt;
        if (field === 'pinHash') return state.legacyPin?.hash;
        return undefined;
      },
    }),
    collection: () => ({ doc: () => memberDoc() }),
  });
  return {
    collection: (name: string) => {
      if (name === 'audit_logs') {
        return { add: async () => { state.auditCalls += 1; } };
      }
      return {
        doc: () => (name === 'terminal_devices' ? memberDoc() : {
          get: async () => ({ exists: true, data: () => ({}), get: () => undefined }),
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
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer valid-token',
    },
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
    legacyPin: undefined,
    writeError: null,
    auditCalls: 0,
  };
}

describe('POST /api/terminal/pin', () => {
  let state: TestState;

  beforeEach(() => {
    process.env.STAFF_PIN_PEPPER = PEPPER;
    delete process.env.STAFF_PIN_LEGACY_PEPPERS;
    vi.clearAllMocks();
    terminalPinAttemptLimiter.clear(`${SUPABASE_ID}:${DEVICE_ID}`);
    state = makeState();
    mocks.verifyIdToken.mockResolvedValue({ uid: LEGACY_UID, sub: SUPABASE_ID, email: 'cashier@example.com' });
    mocks.createCustomToken.mockResolvedValue('{"access_token":"a","refresh_token":"r"}');
    mocks.getSupabaseAdminClient.mockImplementation(() => makeSupabase(state));
    mocks.getDbAdmin.mockImplementation(() => makeDb(state));
  });

  it('accepts an existing PIN stored under the UUID when the client sends a legacy uid', async () => {
    const response = await POST(makeRequest('verify-pin'));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload.customToken).toBe('{"access_token":"a","refresh_token":"r"}');
    expect(mocks.createCustomToken).toHaveBeenCalledWith(SUPABASE_ID, expect.any(Object));
    expect(state.auditCalls).toBe(1);
  });

  it('accepts a PIN hashed with a configured legacy pepper', async () => {
    state.staffPins = [{
      uid: SUPABASE_ID,
      pin_salt: 'legacy-salt',
      pin_hash: scryptSync('1234', 'legacy-salt' + 'old-pepper', 64).toString('hex'),
    }];
    process.env.STAFF_PIN_LEGACY_PEPPERS = 'old-pepper';

    const response = await POST(makeRequest('verify-pin'));
    expect(response.status).toBe(200);
  });

  it('rejects an old PIN left in a legacy member record after a canonical replacement', async () => {
    state.staffPins = [{
      uid: SUPABASE_ID,
      pin_salt: 'new-salt',
      pin_hash: scryptSync('5678', 'new-salt' + PEPPER, 64).toString('hex'),
    }];
    state.legacyPin = {
      salt: 'old-salt',
      hash: scryptSync('1234', 'old-salt' + PEPPER, 64).toString('hex'),
    };

    expect((await POST(makeRequest('verify-pin', { pin: '1234' }))).status).toBe(401);
    expect((await POST(makeRequest('verify-pin', { pin: '5678' }))).status).toBe(200);
  });

  it('rejects an incorrect PIN without issuing a session', async () => {
    const response = await POST(makeRequest('verify-pin', { pin: '9999' }));
    expect(response.status).toBe(401);
    expect(mocks.createCustomToken).not.toHaveBeenCalled();
    expect(state.auditCalls).toBe(0);
  });

  it('reports a missing PIN instead of treating it as invalid', async () => {
    state.staffPins = [];
    const response = await POST(makeRequest('verify-pin'));
    expect(response.status).toBe(409);
  });

  it('saves a PIN through the direct Supabase fallback when the RPC is unavailable', async () => {
    const response = await POST(makeRequest('set-own-pin', { pin: '5678' }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({ success: true, hasPin: true, rpcUsed: false });
  });

  it('does not report success when a PIN write fails', async () => {
    state.writeError = 'permission denied';
    const response = await POST(makeRequest('set-own-pin', { pin: '5678' }));
    expect(response.status).toBe(500);
    const payload = await response.json();
    expect(payload.success).toBeUndefined();
  });

  it('blocks disabled and unapproved staff', async () => {
    state.profile = { ...state.profile, disabled: true };
    expect((await POST(makeRequest('verify-pin'))).status).toBe(403);

    state.profile = { ...makeState().profile, approval_status: 'pending' };
    expect((await POST(makeRequest('verify-pin'))).status).toBe(403);
  });
});
