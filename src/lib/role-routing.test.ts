import { describe, expect, it } from 'vitest';
import { canRoleAccessUnitPath, getRoleHomeRoute } from './role-routing';

describe('role-routing access guards', () => {
  it('allows ADMIN and SUPER_ADMIN across unit paths without unit assignment', () => {
    expect(canRoleAccessUnitPath('ADMIN', '/attendants', [])).toBe(true);
    expect(canRoleAccessUnitPath('SUPER_ADMIN', '/lounge', [])).toBe(true);
    expect(canRoleAccessUnitPath('ADMIN', '/store', [])).toBe(true);
  });

  it('allows MANAGER across operational unit paths without unit assignment', () => {
    expect(canRoleAccessUnitPath('MANAGER', '/attendants', [])).toBe(true);
    expect(canRoleAccessUnitPath('MANAGER', '/carwash', [])).toBe(true);
    expect(canRoleAccessUnitPath('MANAGER', '/lounge', [])).toBe(true);
  });

  it('restricts ordinary staff to assigned units and allowed roles', () => {
    expect(canRoleAccessUnitPath('ATTENDANT', '/attendants', ['CARWASH'])).toBe(true);
    expect(canRoleAccessUnitPath('ATTENDANT', '/attendants', [])).toBe(false);
    expect(canRoleAccessUnitPath('CASHIER', '/lounge', ['LOUNGE'])).toBe(true);
    expect(canRoleAccessUnitPath('CASHIER', '/lounge', ['STORE'])).toBe(false);
    expect(canRoleAccessUnitPath('CASHIER', '/attendants', ['CARWASH'])).toBe(true);
    expect(canRoleAccessUnitPath('STOREKEEPER', '/carwash', ['CARWASH'])).toBe(false);
  });

  it('keeps role home routes stable for admin/staff', () => {
    expect(getRoleHomeRoute({ role: 'ADMIN' })).toBe('/dashboard');
    expect(getRoleHomeRoute({ role: 'ATTENDANT' })).toBe('/carwash');
    expect(getRoleHomeRoute({ role: 'KITCHEN' })).toBe('/kds');
  });
});
