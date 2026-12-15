
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import AttendantsPage from './page';
import { mockUseCollection } from '@/test/setup';

vi.mock('@/components/carwash/commission-breakdown-panel', () => ({
  CommissionBreakdownPanel: () => null,
}));

describe('Personnel Performance Tracking', () => {
  it('aggregates revenue and commissions for detailers', () => {
    // Mock staff
    const mockStaff = [{ uid: 'att1', displayName: 'John Detailer', email: 'john@urban.co.ke', role: 'ATTENDANT' }];
    // Mock completed jobs for John
    const now = Date.now();
    const mockJobs = [
      { id: 'j1', attendantId: 'John Detailer', status: 'COMPLETED', price: 1000, commission: 300, commissionVerified: true, timestamp: now },
      { id: 'j2', attendantId: 'John Detailer', status: 'COMPLETED', price: 500, commission: 150, commissionReversedAmount: 50, commissionVerified: true, timestamp: now },
      { id: 'j3', attendantId: 'John Detailer', status: 'QUEUED', price: 900, commission: 270, timestamp: now },
      { id: 'j4', attendantId: 'John Detailer', status: 'CANCELLED', price: 200, commission: 60, timestamp: now },
      { id: 'j5', attendantId: 'John Detailer', status: 'COMPLETED', price: 800, commission: 240, timestamp: now }
    ];

    const mockLedger = [
      { id: 'e1', ticketId: 'j1', attendantId: 'att1', attendantName: 'John Detailer', status: 'POSTED', entryType: 'EARNED', commissionAmount: 300, createdAt: new Date(now).toISOString() },
      { id: 'e2', ticketId: 'j2', attendantId: 'att1', attendantName: 'John Detailer', status: 'POSTED', entryType: 'EARNED', commissionAmount: 150, createdAt: new Date(now).toISOString() },
      { id: 'e3', ticketId: 'j2', attendantId: 'att1', attendantName: 'John Detailer', status: 'POSTED', entryType: 'REVERSAL', commissionAmount: -50, createdAt: new Date(now).toISOString() },
      { id: 'e4', ticketId: 'j5', attendantId: 'att1', attendantName: 'John Detailer', status: 'POSTED', entryType: 'EARNED', commissionAmount: 240, createdAt: new Date(now).toISOString() },
    ];

    mockUseCollection
      .mockReturnValueOnce({ data: mockStaff, loading: false, error: null } as any)
      .mockReturnValueOnce({ data: mockJobs, loading: false, error: null } as any)
      .mockReturnValueOnce({ data: mockLedger, loading: false, error: null } as any);

    render(<AttendantsPage />);
    
    // Revenue uses completed job snapshots.
    expect(screen.getAllByText(/KES 2,300/i).length).toBeGreaterThan(0);
    // Net commission is ledger-earned 300 + 150 - 50 + 240 = 640.
    expect(screen.getAllByText(/KES 640/i).length).toBeGreaterThan(0);
    // Three distinct completed tickets.
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);
  });

  it('matches jobs recorded against attendant profile id and sums commissions + tips in minor units', () => {
    const mockStaff = [{ id: 'uuid-att-2', uid: 'legacy-att-2', displayName: 'Mary Wash', email: 'mary@urban.co.ke', role: 'ATTENDANT' }];
    const now = Date.now();
    const mockJobs = [
      { id: 'j1', attendantId: 'uuid-att-2', status: 'COMPLETED', price: 0.1, commission: 0.1, tip: 0.2, commissionVerified: true, timestamp: now },
      { id: 'j2', attendantId: 'legacy-att-2', status: 'COMPLETED', price: 0.2, commission: 0.2, tip: 0.1, commissionVerified: true, timestamp: now },
    ];

    const mockLedger = [
      { id: 'e1', ticketId: 'j1', attendantId: 'uuid-att-2', status: 'POSTED', entryType: 'EARNED', commissionAmount: 0.1, createdAt: new Date(now).toISOString() },
      { id: 'e2', ticketId: 'j2', attendantId: 'legacy-att-2', status: 'POSTED', entryType: 'EARNED', commissionAmount: 0.2, createdAt: new Date(now).toISOString() },
    ];

    mockUseCollection
      .mockReturnValueOnce({ data: mockStaff, loading: false, error: null } as ReturnType<typeof mockUseCollection>)
      .mockReturnValueOnce({ data: mockJobs, loading: false, error: null } as ReturnType<typeof mockUseCollection>)
      .mockReturnValueOnce({ data: mockLedger, loading: false, error: null } as ReturnType<typeof mockUseCollection>);

    render(<AttendantsPage />);
    expect(screen.getAllByText(/KES 0\.6/i).length).toBeGreaterThan(0);
  });
});
