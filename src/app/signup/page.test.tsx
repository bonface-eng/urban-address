import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SignUpPage from './page';
import { mockUseUser } from '@/test/setup';
import { Toaster } from '@/components/ui/toaster';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => '/signup',
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    getSupabaseBrowserClient: () => ({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      },
    }),
    GoogleAuthProvider: vi.fn(),
    signInWithPopup: vi.fn(),
    doc: vi.fn(() => ({ path: 'users/new-uid' })),
    setDoc: vi.fn().mockResolvedValue(undefined),
    getDoc: vi.fn(),
  };
});

describe('SignUp Integration Architecture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUser.mockReturnValue({ user: null, loading: false });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ redirectTo: '/' }),
    } as Response);
  });

  const fillValidSignUpForm = (fullName: string, email: string) => {
    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), { target: { value: fullName } });
    fireEvent.change(screen.getByPlaceholderText(/Email address/i), { target: { value: email } });
    fireEvent.change(screen.getByPlaceholderText(/Create Password/i), { target: { value: 'StrongPass123!' } });
    fireEvent.change(screen.getByPlaceholderText(/Confirm Password/i), { target: { value: 'StrongPass123!' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Terms and Conditions/i }));
  };

  it('enforces password mismatch validation', () => {
    render(<SignUpPage />);

    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), { target: { value: 'Test User' } });
    fireEvent.change(screen.getByPlaceholderText(/Email address/i), { target: { value: 'test@urban.co.ke' } });
    fireEvent.change(screen.getByPlaceholderText(/Create Password/i), { target: { value: 'Password123!' } });
    fireEvent.change(screen.getByPlaceholderText(/Confirm Password/i), { target: { value: 'Mismatch123!' } });

    const submitBtn = screen.getByRole('button', { name: /Sign Up/i });
    fireEvent.click(submitBtn);

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('renders password strength indicator during entry', () => {
    render(<SignUpPage />);
    const passInput = screen.getByPlaceholderText(/Create Password/i);

    fireEvent.change(passInput, { target: { value: 'weak' } });
    expect(screen.getByText(/^Weak$/i)).toBeInTheDocument();
  });

  it('sends valid registration to the signup API and follows its redirect', async () => {
    render(<SignUpPage />);
    fillValidSignUpForm('Jane Doe', 'newuser@urban.co.ke');
    fireEvent.click(screen.getByRole('button', { name: /Sign Up/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledWith('/api/auth/signup', expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }));
      expect(mockReplace).toHaveBeenCalledWith('/');
    });
    const request = vi.mocked(global.fetch).mock.calls[0]?.[1];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      fullName: 'Jane Doe',
      email: 'newuser@urban.co.ke',
      password: 'StrongPass123!',
      confirmPassword: 'StrongPass123!',
      acceptTerms: true,
    });
  });

  it('submits staff access requests with phone, requested role, and units', async () => {
    render(<SignUpPage />);
    fillValidSignUpForm('Jane Doe', 'staff@urban.co.ke');
    fireEvent.click(screen.getByRole('checkbox', { name: /Request staff access/i }));
    fireEvent.change(screen.getByLabelText(/Requested role/i), { target: { value: 'SUPER_ADMIN' } });
    fireEvent.click(screen.getByLabelText('Lounge'));
    fireEvent.change(screen.getByPlaceholderText(/Phone number/i), { target: { value: '0712345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign Up/i }));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    const request = vi.mocked(global.fetch).mock.calls[0]?.[1];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      accountType: 'STAFF',
      phoneNumber: '0712345678',
      requestedRole: 'SUPER_ADMIN',
      requestedUnits: ['LOUNGE'],
    });
  });

  it('shows the API validation message and does not redirect on registration failure', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'An account with this email already exists. Please sign in instead.', field: 'email' }),
    } as Response);
    render(<SignUpPage />);
    fillValidSignUpForm('Jane Doe', 'existing@urban.co.ke');
    fireEvent.click(screen.getByRole('button', { name: /Sign Up/i }));

    await waitFor(() => {
      expect(screen.getByText(/An account with this email already exists/i, { selector: '#signup-email-error' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
      expect(screen.getByRole('link', { name: 'reset your password' })).toHaveAttribute('href', '/forgot-password');
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('shows friendly error message for user_already_exists', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'An account with this email already exists. Please sign in instead.', field: 'email' }),
    });

    render(
      <>
        <SignUpPage />
        <Toaster />
      </>
    );

    fillValidSignUpForm('Jane Doe', 'existing@urban.co.ke');
    fireEvent.click(screen.getByRole('button', { name: /Sign Up/i }));

    await waitFor(() => {
      expect(screen.getByText(/An account with this email already exists/i)).toBeInTheDocument();
    });
  });
});
