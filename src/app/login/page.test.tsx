import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoginPage from './page';
import { mockUseFirestore, mockUseUser } from '@/test/setup';
import { Toaster } from '@/components/ui/toaster';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/login',
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    GoogleAuthProvider: vi.fn(),
    signInWithPopup: vi.fn(),
    doc: vi.fn(() => ({ path: 'users/uid' })),
    getDoc: vi.fn().mockResolvedValue({ exists: () => true, data: () => ({ role: 'CLIENT' }) }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    addDoc: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    collection: vi.fn(),
  };
});

describe('LoginPage auth flow', () => {
  const fetchMock = vi.fn();
  const refreshAuth = vi.fn(async () => ({ uid: 'client-1', email: 'client@urban.co.ke' }));

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseFirestore.mockReturnValue({});
    mockUseUser.mockReturnValue({ user: null, loading: false, refreshAuth });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/signin') {
        return { ok: true, json: async () => ({ ok: true, redirectTo: '/' }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  it('renders login form components', () => {
    render(<LoginPage />);
    expect(screen.getByPlaceholderText(/Email address/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
  });

  it('navigates to the dedicated independent staff PIN login page', () => {
    render(<LoginPage />);
    expect(screen.getByRole('link', { name: /sign in quickly with pin/i })).toHaveAttribute('href', '/staff/login');
  });

  it.each([
    ['CLIENT', 'client@urban.co.ke', '/'],
    ['CASHIER', 'cashier@urban.co.ke', '/dashboard'],
    ['MANAGER', 'manager@urban.co.ke', '/dashboard'],
    ['SUPERVISOR', 'supervisor@urban.co.ke', '/dashboard'],
    ['STOREKEEPER', 'store@urban.co.ke', '/inventory'],
    ['ATTENDANT', 'attendant@urban.co.ke', '/carwash'],
    ['KITCHEN', 'kitchen@urban.co.ke', '/kds'],
    ['ADMIN', 'gackstoneb@gmail.com', '/dashboard'],
    ['ADMIN', 'bonfacewana3072@gmail.com', '/dashboard'],
  ])('posts credentials for %s (%s), synchronizes auth, and follows the server redirect', async (_role, email, expectedRoute) => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => String(input) === '/api/auth/signin'
      ? { ok: true, json: async () => ({ ok: true, redirectTo: expectedRoute }) }
      : { ok: true, json: async () => ({ ok: true }) });

    render(<LoginPage />);
    fireEvent.change(screen.getByPlaceholderText(/Email address/i), { target: { value: email } });
    fireEvent.change(screen.getByPlaceholderText(/Password/i), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expectedRoute));
    expect(refreshAuth).toHaveBeenCalledOnce();
    const [, request] = fetchMock.mock.calls.find(([input]) => String(input) === '/api/auth/signin')!;
    expect(JSON.parse(request.body)).toMatchObject({ email, password: 'Password123!' });
  });

  it('shows a safe sign-in message for rejected credentials', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => String(input) === '/api/auth/signin'
      ? { ok: false, json: async () => ({ error: 'Invalid email or password.' }) }
      : { ok: true, json: async () => ({ ok: true }) });

    render(<><LoginPage /><Toaster /></>);
    fireEvent.change(screen.getByPlaceholderText(/Email address/i), { target: { value: 'test@user.com' } });
    fireEvent.change(screen.getByPlaceholderText(/Password/i), { target: { value: 'wrongpass' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Invalid email or password/i));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(refreshAuth).not.toHaveBeenCalled();
  });
});
