
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import AttendantsPage from './page';
import { mockUseCollection } from '@/test/setup';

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

    mockUseCollection
      .mockReturnValueOnce({ data: mockStaff, loading: false, error: null } as any) // first call for staff
      .mockReturnValueOnce({ data: mockJobs, loading: false, error: null } as any); // second call for jobs

    render(<AttendantsPage />);
    
    // Revenue: 1500
    expect(screen.getAllByText(/KES 1,500/i).length).toBeGreaterThan(0);
    // Net commissions exclude the reversed KES 50.
    expect(screen.getAllByText(/KES 400/i).length).toBeGreaterThan(0);
    // Job count: 2
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
  });
});
