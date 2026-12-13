import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockVerifyAdminCaller = vi.fn();
const mockGetSupabaseAdminClient = vi.fn();
const mockAuditAdd = vi.fn();

vi.mock('@/lib/admin-auth', () => ({
  verifyAdminCaller: (...args: any[]) => mockVerifyAdminCaller(...args),
  createPinHash: () => ({ salt: 's', hash: 'h' }),
  VALID_STAFF_ROLES: [],
}));
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => mockGetSupabaseAdminClient(),
}));
vi.mock('@/lib/db/admin', () => ({
  getDbAdmin: () => ({ collection: () => ({ add: mockAuditAdd }) }),
  getAdminApp: vi.fn(),
}));
vi.mock('@/lib/staff-notifications', () => ({
  notifyPrimaryStaffRequest: vi.fn(),
  notifyStaffAccessDecision: vi.fn(),
}));

import { adminDeleteUser } from './actions';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

const ADMIN_CALLER = { uid: 'admin-1', email: 'admin@test.com', role: 'ADMIN', isPrimarySuperAdmin: false };

function makeBuilder(table: string, state: { profile: any; adminCount: number; logError: any; calls: string[] }) {
  const builder: any = {
    _countMode: false,
    select: (_cols?: string, opts?: any) => { if (opts?.head) builder._countMode = true; return builder; },
    or: () => builder,
    in: () => builder,
    neq: () => builder,
    eq: () => builder,
    ilike: () => builder,
    update: () => { builder._op = 'update'; state.calls.push(`update:${table}`); return builder; },
    delete: () => { builder._op = 'delete'; state.calls.push(`delete:${table}`); return builder; },
    insert: () => { builder._op = 'insert'; state.calls.push(`insert:${table}`); return builder; },
    maybeSingle: async () => ({ data: table === 'profiles' ? state.profile : null, error: null }),
    single: async () => ({ data: state.profile, error: null }),
    then: (resolve: any) => {
      if (builder._op === 'insert') return Promise.resolve({ error: state.logError }).then(resolve);
      if (builder._countMode) return Promise.resolve({ count: state.adminCount, error: null }).then(resolve);
      return Promise.resolve({ error: null, data: null }).then(resolve);
    },
  };
  return builder;
}

describe('adminDeleteUser permanent delete', () => {
  const state = {
    profile: { id: 'staff-1', uid: 'staff-1', email: 'staff@test.com', role: 'CASHIER', display_name: 'Casey Cashier', is_super_admin: false },
    adminCount: 2,
    logError: null as any,
    calls: [] as string[],
  };
  const deleteUserMock = vi.fn(async () => ({ error: null }));

  beforeEach(() => {
    vi.clearAllMocks();
    state.calls.length = 0;
    state.logError = null;
    state.adminCount = 2;
    state.profile = { id: 'staff-1', uid: 'staff-1', email: 'staff@test.com', role: 'CASHIER', display_name: 'Casey Cashier', is_super_admin: false };
    mockVerifyAdminCaller.mockResolvedValue(ADMIN_CALLER);
    mockGetSupabaseAdminClient.mockImplementation(() => ({
      from: (t: string) => makeBuilder(t, state),
      auth: { admin: { deleteUser: deleteUserMock } },
    }));
    mockAuditAdd.mockResolvedValue({});
  });

  it('rejects when the caller is not an admin', async () => {
    mockVerifyAdminCaller.mockRejectedValue(new Error('ADMIN_PRIVILEGES_REQUIRED'));
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('blocks deleting your own account', async () => {
    state.profile = { ...state.profile, id: 'admin-1', uid: 'admin-1' };
    const res = await adminDeleteUser('admin-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(res.message).toContain('own');
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('blocks deleting the primary super administrator', async () => {
    state.profile = { ...state.profile, id: PRIMARY_SUPER_ADMIN_ID, uid: PRIMARY_SUPER_ADMIN_ID };
    const res = await adminDeleteUser(PRIMARY_SUPER_ADMIN_ID, { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('blocks deleting the last remaining admin', async () => {
    mockVerifyAdminCaller.mockResolvedValue({ ...ADMIN_CALLER, uid: 'primary-1', role: 'SUPER_ADMIN', isPrimarySuperAdmin: true });
    state.profile = { ...state.profile, role: 'ADMIN' };
    state.adminCount = 0;
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(res.message).toContain('at least one active administrator');
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('blocks when the typed name does not match', async () => {
    const res = await adminDeleteUser('staff-1', { confirmName: 'Wrong Person', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('fails closed when the admin action log is unavailable', async () => {
    state.logError = { message: 'relation admin_action_log does not exist' };
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(res.message).toContain('admin_full_access migration');
    expect(deleteUserMock).not.toHaveBeenCalled();
    expect(state.calls.some(c => c.startsWith('delete:'))).toBe(false);
  });

  it('allows a manager to permanently delete a non-admin staff account', async () => {
    mockVerifyAdminCaller.mockResolvedValue({ uid: 'mgr-1', email: 'manager@test.com', role: 'MANAGER', isPrimarySuperAdmin: false });
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(true);
    expect(deleteUserMock).toHaveBeenCalledWith('staff-1');
    const logCall = state.calls.indexOf('insert:admin_action_log');
    expect(logCall).toBeGreaterThan(-1);
  });

  it('blocks a manager from deleting an administrator account', async () => {
    mockVerifyAdminCaller.mockResolvedValue({ uid: 'mgr-1', email: 'manager@test.com', role: 'MANAGER', isPrimarySuperAdmin: false });
    state.profile = { ...state.profile, role: 'ADMIN' };
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(false);
    expect(res.message).toContain('Managers cannot delete administrator accounts');
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('permanently deletes a staff account after logging and nullifying history links', async () => {
    const res = await adminDeleteUser('staff-1', { confirmName: 'Casey Cashier', confirmText: 'DELETE', idToken: 'tok' });
    expect(res.success).toBe(true);
    expect(res.mode).toBe('hard-deleted');
    expect(state.calls).toContain('insert:admin_action_log');
    expect(state.calls).toContain('update:user_held_bills');
    expect(state.calls).toContain('update:user_fleet');
    expect(deleteUserMock).toHaveBeenCalledWith('staff-1');
    expect(state.calls).toContain('delete:profiles');
  });
});
