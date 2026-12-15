
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SalesHistoryPage from './page';
import { mockUseCollection, mockUseProfile } from '@/test/setup';

describe('Sales Ledger & Clearance', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockUseProfile.mockReturnValue({
      role: 'ADMIN',
      profile: { uid: 'test-uid', displayName: 'Admin User', email: 'admin@urban.co.ke' },
      isSuperAdmin: true,
      isEmployee: true,
      loading: false,
      isManualAuth: true,
      switchRole: vi.fn()
    });
  });
  it('renders paid orders and sales volume KPI', async () => {
    mockUseCollection.mockReturnValue({
      data: [
        { id: 'ORDER-123', type: 'STORE', total: 5000, status: 'PAID', timestamp: Date.now() }
      ],
      loading: false
    });

    render(<SalesHistoryPage />);

    expect(screen.getByText(/SALES VOLUME/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 5,000/i).length).toBeGreaterThan(0);
  });

  it('switches to active backlog tab for pending orders', async () => {
    mockUseCollection.mockReturnValue({
      data: [{ id: 'PENDING-1', type: 'LOUNGE', total: 1000, status: 'PENDING', timestamp: Date.now() }],
      loading: false
    });

    render(<SalesHistoryPage />);
    const backlogTab = screen.getByRole('button', { name: /Active Backlog/i });
    fireEvent.click(backlogTab);

    expect(screen.getByText(/PENDING BACKLOG/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 1,000/i).length).toBeGreaterThan(0);
  });

  it('shows pending/held lounge bills in transaction history (same record)', async () => {
    mockUseCollection.mockReturnValue({
      data: [
        { id: 'HELD-LOUNGE-1', type: 'LOUNGE', total: 2500, status: 'PENDING', timestamp: Date.now(), cashierName: 'Jane Maina', tableNumber: '04' }
      ],
      loading: false
    });

    render(<SalesHistoryPage />);

    // Default tab is Audit/History - held bill must be visible there.
    expect(screen.getByText(/PENDING \/ HELD/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 2,500/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Jane Maina/i)).toBeInTheDocument();
  });

  it('defaults to ALL TIME so old historical sales are visible', async () => {
    const oldTs = new Date('2024-01-15T10:00:00Z').getTime();
    mockUseCollection.mockReturnValue({
      data: [
        { id: 'OLD-ORDER-1', type: 'LOUNGE', total: 3200, status: 'PAID', timestamp: oldTs, cashierName: 'Old Cashier' }
      ],
      loading: false,
      error: null
    });

    render(<SalesHistoryPage />);

    expect(screen.getAllByText(/KES 3,200/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Old Cashier/i)).toBeInTheDocument();
  });

  it('shows an error state (not a silent empty state) when orders query fails', async () => {
    mockUseCollection.mockReturnValue({
      data: null,
      loading: false,
      error: { message: 'permission denied' }
    });

    render(<SalesHistoryPage />);

    expect(screen.getByText(/Could not load sales records/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });
});
