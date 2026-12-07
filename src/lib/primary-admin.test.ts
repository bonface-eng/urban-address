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

  it('keeps the regular Admin role out of the unrestricted Super Admin route set', () => {
    expect(getRoleBaselinePaths('ADMIN')).toContain('/employees');
    expect(getRoleBaselinePaths('ADMIN')).not.toContain('*');
  });
});
