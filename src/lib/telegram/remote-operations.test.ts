import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/admin', () => ({ getDbAdmin: vi.fn() }));
vi.mock('../logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { calculateNetCashSales } from './remote-operations';

describe('calculateNetCashSales', () => {
  it('treats fully refunded cash orders as zero net cash instead of double-subtracting', () => {
    const net = calculateNetCashSales([
      { paymentMethod: 'CASH', status: 'PAID', total: 1500 },
      { paymentMethod: 'CASH', status: 'REFUNDED', total: 1000 },
      { paymentMethod: 'CASH', paymentStatus: 'REFUNDED', status: 'CANCELLED', total: 500 },
      { paymentMethod: 'MPESA', status: 'PAID', total: 2000 },
    ]);

    expect(net).toBe(1500);
  });

  it('deducts partial cash refunds accurately in minor units without float drift', () => {
    const net = calculateNetCashSales([
      { paymentMethod: 'CASH', status: 'PARTIALLY_REFUNDED', total: 100.2, refundedAmount: 0.1 },
      { cashTendered: 500, status: 'PAID', total: 499.9 },
    ]);

    expect(net).toBe(600);
  });
});
