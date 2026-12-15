import { describe, expect, it } from 'vitest';
import { buildCommissionBreakdown } from './carwash-commissions-view';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const ledger = [
  { id: 'e1', ticketId: 'ord-1', lineItemId: 'ord-1:0', attendantId: 'att-1', attendantName: 'Alex', serviceName: 'Normal Wash', baseAmount: 300, rate: 30, commissionAmount: 90, entryType: 'EARNED', eventKey: 'original', status: 'POSTED', createdAt: '2026-12-14T09:00:00Z' },
  // exact duplicate key -> must be counted once
  { id: 'e1', ticketId: 'ord-1', lineItemId: 'ord-1:0', attendantId: 'att-1', attendantName: 'Alex', serviceName: 'Normal Wash', baseAmount: 300, rate: 30, commissionAmount: 90, entryType: 'EARNED', eventKey: 'original', status: 'POSTED', createdAt: '2026-12-14T09:00:00Z' },
  { id: 'e2', ticketId: 'ord-2', lineItemId: 'ord-2:0', attendantId: 'att-1', attendantName: 'Alex', serviceName: 'SUV Wash', baseAmount: 500, rate: 20, commissionAmount: 100, entryType: 'EARNED', eventKey: 'original', status: 'POSTED', createdAt: '2026-12-13T09:00:00Z' },
  { id: 'e3', ticketId: 'ord-2', lineItemId: 'ord-2:0', attendantId: 'att-1', attendantName: 'Alex', serviceName: 'SUV Wash', baseAmount: -500, rate: 20, commissionAmount: -100, entryType: 'REVERSAL', eventKey: 'refund:500.00', status: 'POSTED', createdAt: '2026-12-13T10:00:00Z' },
  { id: 'e4', ticketId: 'ord-3', lineItemId: 'ord-3:0', attendantId: 'att-2', attendantName: 'Beth', serviceName: 'Mystery Service', baseAmount: 0, rate: null, commissionAmount: 0, entryType: 'EARNED', eventKey: 'original', status: 'PENDING_REVIEW', createdAt: '2026-12-14T08:00:00Z' },
];

const jobs = [
  { id: 'j1', orderId: 'ord-1', attendantId: 'att-1', service: 'Normal Wash', price: 300, commission: 90, commissionReversedAmount: 0, commissionVerified: true, status: 'COMPLETED', timestamp: NOW - 3 * 60 * 1000 },
  { id: 'j2', orderId: 'ord-2', attendantId: 'att-1', service: 'SUV Wash', price: 500, commission: 100, commissionReversedAmount: 100, commissionVerified: true, status: 'COMPLETED', timestamp: NOW - DAY },
  // duplicate job for ord-2 (must not double-count sales)
  { id: 'j3', orderId: 'ord-2', attendantId: 'att-1', service: 'SUV Wash', price: 500, commission: 100, commissionReversedAmount: 0, commissionVerified: true, status: 'COMPLETED', timestamp: NOW - DAY },
  { id: 'j4', orderId: 'ord-9', attendantId: 'att-2', service: 'Normal Wash', price: 300, commission: 0, commissionVerified: false, status: 'QUEUED', timestamp: NOW - 9 * DAY },
  // Completed work must count toward performance even if an old snapshot has not been verified.
  { id: 'j5', orderId: 'ord-4', attendantId: 'att-1', service: 'Interior Vacuum', price: 200, commission: 0, commissionVerified: false, status: 'COMPLETED', timestamp: NOW - 2 * DAY },
];

describe('buildCommissionBreakdown', () => {
  const result = buildCommissionBreakdown({
    ledger, jobs,
    services: [{ id: 's1', name: 'Normal Wash', price: 300 }, { id: 's2', name: 'Mystery Service', price: null }],
    payouts: [{ attendantId: 'att-1', amount: 40 }],
    attendants: [
      { id: 'att-1', uid: 'att-1', displayName: 'Alex', email: 'alex@example.test', status: 'active' },
      { id: 'att-2', uid: 'att-2', displayName: 'Beth', email: 'beth@example.test', status: 'active' },
      { id: 'att-3', uid: 'att-3', displayName: 'Charlie', email: 'charlie@example.test', status: 'active' },
    ],
    ordersById: { 'ord-1': { plateNumber: 'KAA 123A' } },
    now: NOW,
  });

  it('per-vehicle rows sum exactly to the attendant total', () => {
    const alex = result.perAttendant.find(a => a.attendantId === 'att-1')!;
    const rowsSum = alex.rows.filter(r => r.commissionStatus === 'earned' || r.commissionStatus === 'reversed')
      .reduce((s, r) => s + r.amount, 0);
    expect(rowsSum).toBeCloseTo(alex.earned, 2);
    expect(alex.earned).toBe(90); // 90 + 100 - 100 reversal, duplicate entry ignored
    expect(alex.vehicles).toBe(2);
    expect(alex.salesValue).toBe(1000); // completed ord-4 is counted; duplicate ord-2 is not
    expect(alex.paid).toBe(40);
    expect(alex.unpaid).toBe(50);
    expect(alex.averagePerVehicle).toBe(45);
    expect(alex.rows[0].plate).toBe('KAA 123A');
  });

  it('includes every active attendant account, including accounts with no commission yet', () => {
    const charlie = result.perAttendant.find(a => a.attendantId === 'att-3')!;
    expect(charlie).toMatchObject({ attendantName: 'Charlie', email: 'charlie@example.test', accountStatus: 'active' });
    expect(charlie.earned).toBe(0);
    expect(charlie.paid).toBe(0);
    expect(charlie.unpaid).toBe(0);
    expect(charlie.rows).toEqual([]);
  });

  it('flags duplicate jobs, stuck jobs and missing-price services', () => {
    expect(result.duplicateJobOrders).toEqual([{ orderId: 'ord-2', count: 2, jobIds: ['j2', 'j3'] }]);
    expect(result.stuckJobs.map(j => j.id)).toEqual(['j4']);
    expect(result.missingPriceServices.map(s => s.id)).toEqual(['s2']);
    expect(result.pendingReviewCount).toBe(1);
  });

  it('reconciles ledger vs jobs snapshots', () => {
    expect(result.reconciliation.ledgerNet).toBe(90);
    expect(result.reconciliation.jobsNet).toBe(90);
    expect(result.reconciliation.mismatch).toBe(false);
  });
});
