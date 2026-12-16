/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles mock untyped Supabase query builders */
import { describe, expect, it } from 'vitest';
import {
  getStoredPinCredentials,
  resolveStaffIdentity,
  staffIdentityUids,
} from './staff-identity';

const PROFILE = {
  id: '11111111-1111-4111-8111-111111111111',
  uid: 'legacy-firebase-uid',
  firebase_id: 'legacy-firebase-uid',
  email: 'cashier@example.com',
  display_name: 'Casey Cashier',
  role: 'CASHIER',
  account_type: 'STAFF',
  approval_status: 'approved',
  status: 'active',
  disabled: false,
};

function makeClient(overrides: { profile?: any; staffPins?: any[]; terminalRows?: any[] } = {}) {
  const profile = overrides.profile === undefined ? PROFILE : overrides.profile;
  const staffPins = overrides.staffPins ?? [];
  const terminalRows = overrides.terminalRows ?? [];

  const builder = (table: string) => {
    const state = { column: '', value: '' };
    const api: any = {
      select: () => api,
      eq: (column: string, value: string) => {
        state.column = column;
        state.value = value;
        return api;
      },
      limit: () => api,
      maybeSingle: async () => {
        if (table !== 'profiles') return { data: null, error: null };
        // Simulate Postgres rejecting a UUID comparison against a legacy uid.
        if (state.column === 'id' && state.value !== profile?.id) {
          return { data: null, error: { message: 'invalid input syntax for type uuid' } };
        }
        const matches = profile && String(profile[state.column] || '') === state.value;
        return { data: matches ? profile : null, error: null };
      },
      then: (resolve: any) => {
        let rows: any[] = [];
        if (table === 'staff_pins') {
          rows = staffPins.filter((row) => row.uid === state.value);
        } else if (table === 'terminal_device_staff') {
          rows = terminalRows.filter(
            (row) => row.uid === state.value && row.device_id === (state as any).deviceId
          );
        }
        return Promise.resolve({ data: rows, error: null }).then(resolve);
      },
    };
    return api;
  };

  return { from: (table: string) => builder(table) } as any;
}

function legacyDbWithPin(salt: string, hash: string) {
  const memberDoc = () => ({
    get: async () => ({
      exists: true,
      get: (field: string) => (field === 'pinSalt' ? salt : field === 'pinHash' ? hash : undefined),
    }),
  });
  return {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: false, get: () => undefined }),
        collection: () => ({ doc: () => memberDoc() }),
      }),
    }),
  } as any;
}

describe('staff identity resolution', () => {
  it('resolves a legacy firebase uid to the canonical Supabase UUID', async () => {
    const identity = await resolveStaffIdentity(makeClient(), 'legacy-firebase-uid');
    expect(identity?.supabaseId).toBe(PROFILE.id);
    expect(identity?.uid).toBe('legacy-firebase-uid');
    expect(identity?.role).toBe('CASHIER');
  });

  it('resolves a Supabase UUID directly', async () => {
    const identity = await resolveStaffIdentity(makeClient(), PROFILE.id);
    expect(identity?.supabaseId).toBe(PROFILE.id);
  });

  it('ignores malformed identifiers instead of building unsafe filters', async () => {
    expect(await resolveStaffIdentity(makeClient(), "abc,' or true--")).toBeNull();
  });

  it('collects PINs stored under both UUID and legacy uid without duplicating them', async () => {
    const identity = await resolveStaffIdentity(makeClient(), 'legacy-firebase-uid');
    expect(identity).not.toBeNull();
    const uids = staffIdentityUids(identity!, 'legacy-firebase-uid');
    expect(uids).toContain(PROFILE.id);
    expect(uids).toContain('legacy-firebase-uid');

    const client = makeClient({
      staffPins: [
        { uid: PROFILE.id, pin_salt: 'salt', pin_hash: 'hash' },
        { uid: 'legacy-firebase-uid', pin_salt: 'salt', pin_hash: 'hash' },
      ],
    });
    const credentials = await getStoredPinCredentials(client, identity!, { rawIdentifier: 'legacy-firebase-uid' });
    expect(credentials).toHaveLength(1);
    expect(credentials[0].source).toBe('staff_pins');
  });

  it('uses a legacy member PIN only while no canonical credential exists', async () => {
    const identity = await resolveStaffIdentity(makeClient(), 'legacy-firebase-uid');
    const legacy = legacyDbWithPin('legacy-salt', 'legacy-hash');

    const fallback = await getStoredPinCredentials(makeClient(), identity!, {
      deviceId: 'terminal-device-001',
      db: legacy,
    });
    expect(fallback.map((credential) => credential.source)).toContain('legacy_terminal_member');

    const client = makeClient({
      staffPins: [{ uid: PROFILE.id, pin_salt: 'new-salt', pin_hash: 'new-hash' }],
    });
    const canonical = await getStoredPinCredentials(client, identity!, {
      deviceId: 'terminal-device-001',
      db: legacy,
    });
    expect(canonical).toHaveLength(1);
    expect(canonical[0].salt).toBe('new-salt');
    expect(canonical[0].source).toBe('staff_pins');
  });
});
