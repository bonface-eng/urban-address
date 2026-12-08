
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import EmployeeDirectory from './page';
import { mockUseCollection, mockUseProfile } from '@/test/setup';

describe('Personnel Management Actions', () => {
  it('opens create account dialog on button click', async () => {
    mockUseCollection.mockReturnValue({
      data: [],
      loading: false
    });
    
    render(<EmployeeDirectory />);
    
    const createButton = screen.getByRole('button', { name: /Add Staff/i });
    fireEvent.click(createButton);
    
    expect(screen.getAllByText(/New Staff Member/i).length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText(/e.g. Samuel Maina/i)).toBeInTheDocument();
  });

  it('validates required fields in the provisioning form', async () => {
    render(<EmployeeDirectory />);
    fireEvent.click(screen.getByRole('button', { name: /Add Staff/i }));
    
    const submitButton = screen.getByRole('button', { name: /Authorize Staff Member/i });
    fireEvent.click(submitButton);
    
    // Form should still be open as HTML5 validation prevents sub
    expect(screen.getAllByText(/New Staff Member/i).length).toBeGreaterThan(0);
  });

  it('filters personnel table based on search input', () => {
    mockUseCollection.mockReturnValue({
      data: [
        { uid: '1', displayName: 'Jane Doe', email: 'jane@urban.co.ke', role: 'CASHIER' },
        { uid: '2', displayName: 'John Smith', email: 'john@urban.co.ke', role: 'MANAGER' }
      ],
      loading: false
    });

    render(<EmployeeDirectory />);
    
    const searchInput = screen.getByPlaceholderText(/Search records.../i);
    fireEvent.change(searchInput, { target: { value: 'Jane' } });
    
    expect(screen.getAllByText(/Jane Doe/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/John Smith/i)).not.toBeInTheDocument();
  });

  it('shows staff requests classified as STAFF and pending in the approval queue', async () => {
    mockUseProfile.mockReturnValue({
      role: 'SUPER_ADMIN',
      profile: { uid: 'primary-admin', displayName: 'Admin User', email: 'admin@urban.co.ke' },
      isSuperAdmin: true,
      isPrimarySuperAdmin: true,
      isEmployee: true,
      loading: false,
      isManualAuth: true,
      switchRole: vi.fn(),
    });
    mockUseCollection.mockReturnValue({
      data: [
        {
          uid: 'applicant-1', displayName: 'Jane Applicant', email: 'jane@urban.co.ke',
          phoneNumber: '+254712345678', role: 'CLIENT', accountType: 'STAFF',
          approvalStatus: 'pending', requestedRole: 'SUPERVISOR', requestedUnits: ['CARWASH'],
        },
      ],
      loading: false,
    });

    render(<EmployeeDirectory />);

    expect(screen.getByRole('tab', { name: 'Pending Approval (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Pending Approval (1)' }));
    expect(await screen.findByText('Jane Applicant')).toBeInTheDocument();
    expect(screen.getByText('+254712345678')).toBeInTheDocument();
    expect(screen.getByText(/Requested SUPERVISOR · CARWASH/)).toBeInTheDocument();
  });
});
