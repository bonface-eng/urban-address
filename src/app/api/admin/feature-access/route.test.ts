import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuthorizeAdminRequest = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();
const calls = { inserted: [] as any[], upserted: [] as any[], deleted: 0 };

vi.mock('@/lib/admin-auth', () => ({
  authorizeAdminRequest: (...args: any[]) => mockAuthorizeAdminRequest(...args),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { GET, PUT } from './route';

const state = {
  defaults: [{ role: 'CASHIER', feature_key: 'inventory', level: 'none' }],
  overrides: [{ user_id: 'user-1', feature_key: 'inventory', level: 'view' }],
  profiles: [{ id: 'user-1', role: 'CASHIER', is_super_admin: false }],
  logError: null as any,
};

function makeBuilder(table: string) {
  const builder: any = {
    _op: 'select',
    select: () => builder,
    limit: () => builder,
    in: () => builder,
    eq: () => builder,
    insert: (payload: any) => { builder._op = 'insert'; calls.inserted.push({ table, payload }); return builder; },
    upsert: (payload: any) => { builder._op = 'upsert'; calls.upserted.push({ table, payload }); return builder; },
    delete: () => { builder._op = 'delete'; return builder; },
    then: (resolve: any) => {
      if (builder._op === 'insert') return Promise.resolve({ error: state.logError }).then(resolve);
      if (builder._op === 'upsert') return Promise.resolve({ error: null }).then(resolve);
      if (builder._op === 'delete') { calls.deleted++; return Promise.resolve({ error: null }).then(resolve); }
      const data = table === 'feature_access_defaults' ? state.defaults
        : table === 'feature_access_overrides' ? state.overrides
        : table === 'profiles' ? state.profiles : [];
      return Promise.resolve({ data, error: null }).then(resolve);
    },
  };
  return builder;
}

const putReq = (body: any) => new NextRequest('http://localhost/api/admin/feature-access', { method: 'PUT', body: JSON.stringify(body) });
const ADMIN = { uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' };
const MANAGER = { uid: 'mgr-1', email: 'manager@test.com', role: 'MANAGER' };

describe('feature-access API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.inserted.length = 0; calls.upserted.length = 0; calls.deleted = 0;
    state.logError = null;
    state.profiles = [{ id: 'user-1', role: 'CASHIER', is_super_admin: false }];
    state.overrides = [{ user_id: 'user-1', feature_key: 'inventory', level: 'view' }];
    state.defaults = [{ role: 'CASHIER', feature_key: 'inventory', level: 'none' }];
    mockGetSupabaseAdminClient.mockImplementation(() => ({ from: (t: string) => makeBuilder(t) }));
  });

  it('blocks non-admin callers with 403', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(null);
    expect((await GET(new NextRequest('http://localhost/api/admin/feature-access'))).status).toBe(403);
    expect((await PUT(putReq({ overrides: [{ user_id: 'user-1', feature_key: 'inventory', level: 'manage' }] }))).status).toBe(403);
  });

  it('rejects changes to locked ADMIN/MANAGER role defaults', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(ADMIN);
    const res = await PUT(putReq({ roleDefaults: [{ role: 'MANAGER', feature_key: 'inventory', level: 'none' }] }));
    expect(res.status).toBe(400);
    expect(calls.upserted).toEqual([]);
  });

  it('blocks a manager from overriding an administrator account', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(MANAGER);
    state.profiles = [{ id: 'user-1', role: 'ADMIN', is_super_admin: false }];
    const res = await PUT(putReq({ overrides: [{ user_id: 'user-1', feature_key: 'inventory', level: 'none' }] }));
    expect(res.status).toBe(403);
    expect(calls.upserted).toEqual([]);
  });

  it('fails closed when the action log is unavailable', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(ADMIN);
    state.logError = { message: 'relation admin_action_log does not exist' };
    const res = await PUT(putReq({ overrides: [{ user_id: 'user-1', feature_key: 'inventory', level: 'manage' }] }));
    expect(res.status).toBe(503);
    expect(calls.upserted).toEqual([]);
  });

  it('applies an override and logs it for an admin', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(ADMIN);
    const res = await PUT(putReq({ overrides: [{ user_id: 'user-1', feature_key: 'inventory', level: 'manage' }] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.updated).toBe(1);
    expect(calls.inserted).toHaveLength(1);
    expect(calls.inserted[0].table).toBe('admin_action_log');
    expect(calls.inserted[0].payload.snapshot.old_level).toBe('view');
    expect(calls.inserted[0].payload.snapshot.new_level).toBe('manage');
    expect(calls.upserted).toHaveLength(1);
  });
});
