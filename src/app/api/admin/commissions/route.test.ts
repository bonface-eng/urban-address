import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuthorizeFeatureRequest = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();
const calls = { inserted: [] as any[] };

vi.mock('@/lib/admin-auth', () => ({
  authorizeFeatureRequest: (...args: any[]) => mockAuthorizeFeatureRequest(...args),
  authorizeAdminRequest: vi.fn(async () => null),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { POST as MARK_PAID } from './mark-paid/route';
import { GET as GET_PAYOUTS } from './payouts/route';

function makeBuilder(table: string, rows: any[] = []) {
  const builder: any = {
    _op: 'select',
    _table: table,
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: (payload: any) => { builder._op = 'insert'; calls.inserted.push(payload); return builder; },
    then: (resolve: any) => {
      if (builder._op === 'insert') return Promise.resolve({ error: null }).then(resolve);
      return Promise.resolve({ data: rows, error: null }).then(resolve);
    },
  };
  return builder;
}

const postReq = (body: any) => new NextRequest('http://localhost/api/admin/commissions/mark-paid', { method: 'POST', body: JSON.stringify(body) });
const CASHIER_CALLER = { uid: 'cashier-1', email: 'cw@test.com', role: 'CASHIER', featureLevel: 'manage' };

describe('carwash commissions payout endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.inserted.length = 0;
    mockGetSupabaseAdminClient.mockImplementation(() => ({
      from: (table: string) => {
        if (table === 'admin_action_log') {
          return makeBuilder(table, [
            { id: 'log-1', actor_id: 'mgr-1', target_id: 'att-1', snapshot: { attendant_id: 'att-1', amount: 40, actor_role: 'CASHIER', receipt_no: 'CWP-1', idempotency_key: 'old-key' }, created_at: '2026-12-14T00:00:00Z' },
          ]);
        }
        if (table === 'carwash_commission_ledger') {
          return makeBuilder(table, [
            { commission_amount: 100, status: 'POSTED' },
            { commission_amount: 30, status: 'POSTED' },
          ]);
        }
        return makeBuilder(table, []);
      },
    }));
  });

  it('rejects mark-paid and payouts without the feature', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(null);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 10, idempotencyKey: 'k1' }))).status).toBe(403);
    expect((await GET_PAYOUTS(new NextRequest('http://localhost/api/admin/commissions/payouts'))).status).toBe(403);
    expect(calls.inserted).toEqual([]);
  });

  it('rejects a non-positive payout amount and missing idempotency key', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 0, idempotencyKey: 'k1' }))).status).toBe(400);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 10 }))).status).toBe(400);
    expect(calls.inserted).toEqual([]);
  });

  it('records a payout with actor role and receipt for an authorized car wash cashier', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    const res = await MARK_PAID(postReq({ attendantId: 'att-1', attendantName: 'Alex', amount: 90, periodLabel: 'ALL TIME', paymentMethod: 'Cash', reference: 'REF1', idempotencyKey: 'k-new' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recorded).toBe(true);
    expect(body.receipt.receipt_no).toMatch(/^CWP-/);
    expect(calls.inserted).toHaveLength(1);
    expect(calls.inserted[0].action).toBe('COMMISSION_MARK_PAID');
    expect(calls.inserted[0].snapshot.actor_role).toBe('CASHIER');
    expect(calls.inserted[0].snapshot.amount).toBe(90);
    expect(calls.inserted[0].snapshot.outstanding_before).toBe(90); // 130 earned - 40 paid
  });

  it('rejects payout exceeding outstanding balance', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    const res = await MARK_PAID(postReq({ attendantId: 'att-1', attendantName: 'Alex', amount: 200, idempotencyKey: 'k-too-much' }));
    expect(res.status).toBe(400);
    expect(calls.inserted).toEqual([]);
  });

  it('returns parsed payouts for authorized callers', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    const res = await GET_PAYOUTS(new NextRequest('http://localhost/api/admin/commissions/payouts'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.payouts).toHaveLength(1);
    expect(body.payouts[0].attendantId).toBe('att-1');
    expect(body.payouts[0].amount).toBe(40);
    expect(body.payouts[0].receiptNo).toBe('CWP-1');
  });
});
