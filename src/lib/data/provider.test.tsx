import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseClientProvider } from './provider';
import { useUser } from './use-user';

const mocks = vi.hoisted(() => ({
  onAuthStateChanged: vi.fn(),
  syncAuthState: vi.fn(),
  getAuth: vi.fn(),
  getSupabaseBrowserClient: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getAuth: mocks.getAuth,
  onAuthStateChanged: mocks.onAuthStateChanged,
  syncAuthState: mocks.syncAuthState,
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: mocks.getSupabaseBrowserClient }));
vi.mock('@/components/DataErrorListener', () => ({ DataErrorListener: () => null }));

function UserStatus({ label }: { label: string }) {
  const { user, loading } = useUser();
  return <div>{`${label}:${loading ? 'loading' : user?.uid ?? 'signed-out'}`}</div>;
}

describe('SupabaseClientProvider auth state', () => {
  const authUser = { uid: 'staff-1', email: 'staff@urban.co.ke' };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSupabaseBrowserClient.mockReturnValue({ auth: {} });
    mocks.getAuth.mockImplementation((client) => client);
    mocks.onAuthStateChanged.mockImplementation((_auth, callback) => {
      callback(null);
      return vi.fn();
    });
    mocks.syncAuthState.mockResolvedValue(authUser);
  });

  it('uses one subscription for all consumers and shares a refreshed session', async () => {
    function RefreshControl() {
      const { refreshAuth } = useUser();
      return <button onClick={() => { void refreshAuth(); }}>Refresh auth</button>;
    }
    render(
      <SupabaseClientProvider>
        <UserStatus label="shell" />
        <UserStatus label="header" />
        <RefreshControl />
      </SupabaseClientProvider>
    );

    expect(mocks.onAuthStateChanged).toHaveBeenCalledOnce();
    expect(screen.getByText('shell:signed-out')).toBeInTheDocument();
    expect(screen.getByText('header:signed-out')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh auth' }));
    await screen.findByText('shell:staff-1');
    expect(screen.getByText('shell:staff-1')).toBeInTheDocument();
    expect(screen.getByText('header:staff-1')).toBeInTheDocument();
    expect(mocks.syncAuthState).toHaveBeenCalledOnce();
    expect(mocks.onAuthStateChanged).toHaveBeenCalledOnce();
  });
});
