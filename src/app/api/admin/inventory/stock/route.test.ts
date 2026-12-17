import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockVerifyAdminCaller = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();

vi.mock('@/lib/admin-auth', () => ({
  verifyAdminCaller: (...args: unknown[]) => mockVerifyAdminCaller(...args),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { POST } from './route';

function makeRequest(body?: unknown, token = 'firebase-token') {
  return new NextRequest('http://localhost/api/admin/inventory/stock', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeSupabase(options: { currentStock?: number | null; conflict?: boolean } = {}) {
  const currentStock = options.currentStock ?? 8;
  let readCount = 0;
  let updatePayload: Record<string, unknown> | null = null;
  const updatedRows: Array<Record<string, unknown>> = [];

  const inventoryBuilder: any = {
    select: () => inventoryBuilder,
    update: (payload: Record<string, unknown>) => {
      updatePayload = payload;
      return inventoryBuilder;
    },
    eq: () => inventoryBuilder,
    is: () => inventoryBuilder,
    maybeSingle: async () => {
      readCount += 1;
      if (readCount === 1) {
        return {
          data: { id: 'product-1', name: 'Engine Oil', unit: 'STORE', stock_level: options.currentStock === undefined ? currentStock : options.currentStock },
          error: null,
        };
      }
      if (options.conflict) return { data: null, error: null };
      const row = { id: 'product-1', name: 'Engine Oil', unit: 'STORE', stock_level: updatePayload?.stock_level };
      updatedRows.push(row);
      return { data: row, error: null };
    },
  };

  const auditBuilder = { insert: async () => ({ error: null }) };
  return {
    from: (table: string) => table === 'inventory' ? inventoryBuilder : auditBuilder,
    updatedRows,
  };
}

describe('POST /api/admin/inventory/stock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyAdminCaller.mockResolvedValue({
      uid: 'admin-1',
      email: 'admin@example.com',
      isSuperAdmin: true,
    });
  });

  it('rejects requests without a Firebase bearer token', async () => {
    const response = await POST(makeRequest({ productId: 'product-1', delta: 1 }, ''));
    expect(response.status).toBe(401);
    expect(mockVerifyAdminCaller).not.toHaveBeenCalled();
  });

  it('rejects authenticated non-super-admins', async () => {
    mockVerifyAdminCaller.mockResolvedValue({ uid: 'manager-1', isSuperAdmin: false });
    const response = await POST(makeRequest({ productId: 'product-1', delta: 1 }));
    expect(response.status).toBe(403);
  });

  it('validates the product and stock delta', async () => {
    const response = await POST(makeRequest({ productId: 'product-1', delta: 0 }));
    expect(response.status).toBe(400);
    expect(mockGetSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it('rejects adjustments that would make stock negative', async () => {
    mockGetSupabaseAdminClient.mockReturnValue(makeSupabase({ currentStock: 2 }));
    const response = await POST(makeRequest({ productId: 'product-1', delta: -3 }));
    expect(response.status).toBe(409);
  });

  it('returns a conflict rather than overwriting a concurrent stock change', async () => {
    mockGetSupabaseAdminClient.mockReturnValue(makeSupabase({ currentStock: 8, conflict: true }));
    const response = await POST(makeRequest({ productId: 'product-1', delta: 1 }));
    expect(response.status).toBe(409);
  });

  it('updates stock for a verified super-administrator and returns the confirmed value', async () => {
    const supabase = makeSupabase({ currentStock: 8 });
    mockGetSupabaseAdminClient.mockReturnValue(supabase);
    const response = await POST(makeRequest({ productId: 'product-1', delta: 2 }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.previousStock).toBe(8);
    expect(body.newStock).toBe(10);
    expect(supabase.updatedRows).toHaveLength(1);
  });
});
