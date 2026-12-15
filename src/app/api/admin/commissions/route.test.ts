import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockAuthorizeFeatureRequest = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();
const mockRpc = vi.fn();
const queryFilters: Array<[string, unknown]> = [];

vi.mock('@/lib/admin-auth', () => ({
  authorizeFeatureRequest: (...args: any[]) => mockAuthorizeFeatureRequest(...args),
  authorizeAdminRequest: vi.fn(async () => null),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));

import { POST as MARK_PAID } from './mark-paid/route';
import { GET as GET_PAYOUTS } from './payouts/route';

function makeBuilder(rows: any[] = []) {
  const builder: any = {
    select: () => builder,
    eq: (column: string, value: unknown) => { queryFilters.push([column, value]); return builder; },
    order: () => builder,
    range: () => builder,
    then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return builder;
}

const postReq = (body: any) => new NextRequest('http://localhost/api/admin/commissions/mark-paid', {
  method: 'POST',
  body: JSON.stringify(body),
});
const CASHIER_CALLER = { uid: 'cashier-1', email: 'cw@test.com', role: 'CASHIER', featureLevel: 'manage' };

describe('carwash commissions payout endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryFilters.length = 0;
    mockGetSupabaseAdminClient.mockImplementation(() => ({
      rpc: mockRpc,
      from: (table: string) => table === 'admin_action_log'
        ? makeBuilder([{
            id: 'log-1',
            actor_id: 'mgr-1',
            actor_email: 'manager@test.com',
            target_id: 'att-1',
            snapshot: {
              attendant_id: 'att-1',
              attendant_name: 'Alex',
              amount: 40,
              actor_role: 'CASHIER',
              receipt_no: 'CWP-1',
              idempotency_key: 'old-key',
              earned_total: 130,
              previously_paid: 0,
              outstanding_before: 130,
              outstanding_after: 90,
            },
            created_at: '2026-12-14T00:00:00Z',
          }])
        : makeBuilder([]),
    }));
  });

  it('rejects mark-paid and payouts without the feature', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(null);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 10, idempotencyKey: 'k1' }))).status).toBe(403);
    expect((await GET_PAYOUTS(new NextRequest('http://localhost/api/admin/commissions/payouts'))).status).toBe(403);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('rejects non-positive, over-precision, and missing idempotency inputs', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 0, idempotencyKey: 'k1' }))).status).toBe(400);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 10.001, idempotencyKey: 'k2' }))).status).toBe(400);
    expect((await MARK_PAID(postReq({ attendantId: 'att-1', amount: 10 }))).status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('records a payout using the atomic database transaction and returns its saved receipt', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    const receipt = {
      attendant_id: 'att-1',
      attendant_name: 'Alex',
      amount: 90,
      actor_role: 'CASHIER',
      receipt_no: 'CWP-NEW',
      earned_total: 130,
      previously_paid: 40,
      outstanding_before: 90,
      outstanding_after: 0,
    };
    mockRpc.mockResolvedValue({ data: { recorded: true, duplicate: false, receipt }, error: null });

    const res = await MARK_PAID(postReq({
      attendantId: 'att-1',
      attendantName: 'Alex',
      amount: 90,
      periodLabel: 'ALL TIME',
      paymentMethod: 'Cash',
      reference: 'REF1',
      idempotencyKey: 'k-new',
    }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recorded).toBe(true);
    expect(body.receipt.receipt_no).toBe('CWP-NEW');
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('record_carwash_commission_payout', expect.objectContaining({
      p_attendant_id: 'att-1',
      p_amount: 90,
      p_idempotency_key: 'k-new',
      p_actor_role: 'CASHIER',
    }));
  });

  it('returns a conflict when the database says the payout exceeds the locked balance', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'PAYOUT_EXCEEDS_BALANCE', details: 'KES 90.00 available.' },
    });
    const res = await MARK_PAID(postReq({ attendantId: 'att-1', attendantName: 'Alex', amount: 200, idempotencyKey: 'k-too-much' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('KES 90.00 available');
  });

  it('returns the original receipt on an idempotent retry without a second payment', async () => {
    mockAuthorizeFeatureRequest.mockResolvedValue(CASHIER_CALLER);
    const receipt = { attendant_id: 'att-1', amount: 90, receipt_no: 'CWP-ORIGINAL' };
    mockRpc.mockResolvedValue({ data: { recorded: true, duplicate: true, receipt }, error: null });
    const res = await MARK_PAID(postReq({ attendantId: 'att-1', amount: 90, idempotencyKey: 'same-key' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.duplicate).toBe(true);
    expect(body.receipt.receipt_no).toBe('CWP-ORIGINAL');
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it('limits attendant payout receipt history to the signed-in attendant account', async () => {
    mockAuthorizeFeatureRequest
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ uid: 'att-1', email: 'alex@test.com', role: 'ATTENDANT' });
    const res = await GET_PAYOUTS(new NextRequest('http://localhost/api/admin/commissions/payouts'));
    expect(res.status).toBe(200);
    expect(queryFilters).toContainEqual(['target_id', 'att-1']);
  });

  it('returns saved payout receipts for authorized callers', async () => {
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
