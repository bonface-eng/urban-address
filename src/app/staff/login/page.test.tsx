import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StaffPinLoginPage from './page';

const mockReplace = vi.fn();
const mockRefresh = vi.fn();
const mockRefreshAuth = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh, push: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));
vi.mock('@/lib/data', () => ({
  useUser: () => ({ user: null, loading: false, refreshAuth: mockRefreshAuth }),
}));

describe('Independent staff PIN login page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefreshAuth.mockResolvedValue(null);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, redirectTo: '/lounge' }),
    }));
  });

  it('renders the staff identity field and numeric PIN keypad', () => {
    render(<StaffPinLoginPage />);
    expect(screen.getByLabelText(/staff email or staff id/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/four-digit pin/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /enter 1/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in with pin/i })).toBeInTheDocument();
  });

  it('posts the identity and PIN, refreshes Supabase auth, and redirects to the role workspace', async () => {
    render(<StaffPinLoginPage />);
    fireEvent.change(screen.getByLabelText(/staff email or staff id/i), { target: { value: 'cashier@example.com' } });
    fireEvent.change(screen.getByLabelText(/four-digit pin/i), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in with pin/i }));

    await waitFor(() => expect(mockRefreshAuth).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledWith('/api/auth/pin', expect.objectContaining({
      method: 'POST',
      cache: 'no-store',
      body: expect.stringContaining('"identifier":"cashier@example.com"'),
    }));
    expect(mockReplace).toHaveBeenCalledWith('/lounge');
    expect(mockRefresh).toHaveBeenCalledOnce();
  });

  it('shows a generic server authentication error and clears the entered PIN', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Staff ID or PIN is incorrect.' }),
    }));
    render(<StaffPinLoginPage />);
    fireEvent.change(screen.getByLabelText(/staff email or staff id/i), { target: { value: 'unknown@example.com' } });
    fireEvent.change(screen.getByLabelText(/four-digit pin/i), { target: { value: '9999' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in with pin/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Staff ID or PIN is incorrect.');
    expect(screen.getByLabelText(/four-digit pin/i)).toHaveValue('');
    expect(mockRefreshAuth).not.toHaveBeenCalled();
  });
});
