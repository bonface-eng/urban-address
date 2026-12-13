import { describe, expect, it } from 'vitest';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';
import { getRoleBaselinePaths, getRoleHomeRoute } from '@/lib/role-routing';

describe('Primary Super Admin identity and role routing', () => {
  it('uses the supplied immutable Auth user ID as the sole primary identity', () => {
    expect(PRIMARY_SUPER_ADMIN_ID).toBe('249ed576-5541-47f5-a6ca-fcfac34b376c');
  });

  it('does not grant root routing because of a legacy administrator email', () => {
    expect(getRoleHomeRoute({ role: 'CLIENT', email: 'gackstoneb@gmail.com' })).toBe('/');
  });

  it('gives the regular Admin role full route access (admin full control)', () => {
    expect(getRoleBaselinePaths('ADMIN')).toContain('*');
    expect(getRoleBaselinePaths('MANAGER')).toContain('*');
    expect(getRoleBaselinePaths('CASHIER')).not.toContain('*');
    expect(getRoleBaselinePaths('SUPERVISOR')).not.toContain('*');
  });
});
