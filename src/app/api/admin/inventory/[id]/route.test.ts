import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuthorizeAdminRequest = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();
const calls = { insert: [] as any[], deleted: [] as string[] };


vi.mock('@/lib/admin-auth', () => ({
  authorizeAdminRequest: (...args: any[]) => mockAuthorizeAdminRequest(...args),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { GET, DELETE } from './route';

const ITEM = { id: 'prod-1', name: 'Engine Oil', unit: 'STORE', price: 1000, cost_price: 700, stock_level: 5 };

function makeBuilder(table: string, state: { logError: any; countError: any }) {
  const builder: any = {
    _table: table,
    _op: 'select',
    _countMode: false,
    select: (_cols?: string, opts?: any) => { if (opts?.head) builder._countMode = true; return builder; },
    eq: () => builder,
    contains: () => builder,
    limit: () => builder,
    single: async () => ({ data: ITEM, error: null }),
    maybeSingle: async () => ({ data: ITEM, error: null }),
    insert: (payload: any) => { builder._op = 'insert'; calls.insert.push({ table, payload }); return builder; },
    delete: () => { builder._op = 'delete'; return builder; },
    then: (resolve: any) => {
      if (builder._op === 'insert') return Promise.resolve({ error: state.logError }).then(resolve);
      if (builder._op === 'delete') { calls.deleted.push(table); return Promise.resolve({ error: null }).then(resolve); }
      if (builder._countMode) return Promise.resolve({ count: 2, error: state.countError }).then(resolve);
      return Promise.resolve({ data: ITEM, error: null }).then(resolve);
    },
  };
  return builder;
}

const req = (method: string, body?: any) =>
  new NextRequest('http://localhost/api/admin/inventory/prod-1', {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const ctx = { params: Promise.resolve({ id: 'prod-1' }) };

describe('admin inventory delete endpoint', () => {
  let state = { logError: null as any, countError: null as any };

  beforeEach(() => {
    vi.clearAllMocks();
    calls.insert.length = 0;
    calls.deleted.length = 0;
    state = { logError: null, countError: null };
    mockGetSupabaseAdminClient.mockImplementation(() => ({ from: (t: string) => makeBuilder(t, state) }));
  });

  it('blocks non-admin callers with 403', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(null);
    expect((await GET(req('GET'), ctx)).status).toBe(403);
    expect((await DELETE(req('DELETE', { confirmName: 'Engine Oil' }), ctx)).status).toBe(403);
    expect(calls.deleted).toEqual([]);
  });

  it('rejects a mismatched confirmation name without deleting', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue({ uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' });
    const res = await DELETE(req('DELETE', { confirmName: 'Wrong Name' }), ctx);
    expect(res.status).toBe(400);
    expect(calls.deleted).toEqual([]);
  });

  it('fails closed when the admin action log is unavailable', async () => {
    state.logError = { message: 'relation admin_action_log does not exist' };
    mockAuthorizeAdminRequest.mockResolvedValue({ uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' });
    const res = await DELETE(req('DELETE', { confirmName: 'Engine Oil' }), ctx);
    expect(res.status).toBe(503);
    expect(calls.deleted).toEqual([]);
  });

  it('fails closed when reference counting fails during impact analysis', async () => {
    state.countError = { message: 'permission denied while reading order references' };
    mockAuthorizeAdminRequest.mockResolvedValue({ uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' });

    const getRes = await GET(req('GET'), ctx);
    expect(getRes.status).toBe(500);

    const deleteRes = await DELETE(req('DELETE', { confirmName: 'Engine Oil' }), ctx);
    expect(deleteRes.status).toBe(500);
    expect(calls.insert).toEqual([]);
    expect(calls.deleted).toEqual([]);
  });

  it('logs a snapshot then deletes for a confirmed admin request', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue({ uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' });
    const res = await DELETE(req('DELETE', { confirmName: 'Engine Oil' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deleted).toBe(true);
    expect(body.impact.totalReferences).toBeGreaterThan(0);
    expect(calls.insert).toHaveLength(1);
    expect(calls.insert[0].table).toBe('admin_action_log');
    expect(calls.insert[0].payload.snapshot.row.name).toBe('Engine Oil');
    expect(calls.deleted).toEqual(['inventory']);
  });
});
