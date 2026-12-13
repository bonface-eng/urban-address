import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuthorizeAdminRequest = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();

vi.mock('@/lib/admin-auth', () => ({
  authorizeAdminRequest: (...args: any[]) => mockAuthorizeAdminRequest(...args),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { GET } from './route';

function makeBuilder(rows: any[]) {
  const builder: any = {
    select: () => builder,
    order: () => builder,
    limit: () => builder,
    eq: () => builder,
    gte: () => builder,
    lte: () => builder,
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return builder;
}

describe('admin action-log API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks non-admin callers with 403', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue(null);
    const res = await GET(new NextRequest('http://localhost/api/admin/action-log'));
    expect(res.status).toBe(403);
  });

  it('returns entries for admins', async () => {
    mockAuthorizeAdminRequest.mockResolvedValue({ uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN' });
    mockGetSupabaseAdminClient.mockReturnValue({
      from: () => makeBuilder([{ id: 'log-1', action: 'INVENTORY_DELETE', target_id: 'prod-1' }]),
    });
    const res = await GET(new NextRequest('http://localhost/api/admin/action-log?action=INVENTORY_DELETE'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0].action).toBe('INVENTORY_DELETE');
  });
});
