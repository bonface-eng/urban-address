import { describe, expect, it } from 'vitest';
import { can, canModifyStaff, hasPermission, isFullAdminRole, type AppAction } from './permissions';

const ALL_ACTIONS: AppAction[] = [
  'inventory.view', 'inventory.create', 'inventory.edit', 'inventory.delete',
  'inventory.adjustStock', 'inventory.import', 'inventory.transfer', 'inventory.export',
  'services.manage', 'services.delete', 'suppliers.manage',
  'staff.manage', 'staff.suspend', 'staff.delete', 'admin.actionLog.view',
  'finance.view', 'reports.view', 'fraud.view',
];

describe('central permission helper', () => {
  it('grants ADMIN and SUPER_ADMIN every action', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'admin']) {
      for (const action of ALL_ACTIONS) expect(can(role, action)).toBe(true);
      expect(isFullAdminRole(role)).toBe(true);
    }
    expect(can({ role: 'CLIENT', isSuperAdmin: true }, 'staff.delete')).toBe(true);
  });

  it('grants MANAGER full parity with ADMIN for every action', () => {
    for (const action of ALL_ACTIONS) expect(can('MANAGER', action)).toBe(true);
    expect(can('manager', 'staff.delete')).toBe(true);
    expect(hasPermission('MANAGER', 'inventory.delete')).toBe(true);
  });

  it('denies a suspended or disabled manager everything', () => {
    expect(can({ role: 'MANAGER', status: 'suspended' }, 'inventory.delete')).toBe(false);
    expect(can({ role: 'MANAGER', disabled: true }, 'staff.delete')).toBe(false);
    expect(can({ role: 'ADMIN', status: 'deleted' }, 'inventory.edit')).toBe(false);
    expect(canModifyStaff({ id: 'm1', role: 'MANAGER', status: 'suspended' }, { id: 's1', role: 'CASHIER' })).toBe(false);
  });

  it('never grants destructive or admin-only actions to other non-admin roles', () => {
    const destructive: AppAction[] = ['inventory.delete', 'services.delete', 'staff.manage', 'staff.suspend', 'staff.delete', 'admin.actionLog.view'];
    for (const role of ['SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN', 'CLIENT', '', null]) {
      for (const action of destructive) expect(can(role, action)).toBe(false);
    }
  });

  it('keeps existing operational baselines for non-admin roles without widening them', () => {
    expect(can('STOREKEEPER', 'inventory.view')).toBe(true);
    expect(can('STOREKEEPER', 'inventory.edit')).toBe(true);
    expect(can('CASHIER', 'inventory.view')).toBe(false);
    expect(can('CASHIER', 'inventory.export')).toBe(true);
    expect(can('MANAGER', 'finance.view')).toBe(true);
    expect(can('MANAGER', 'reports.view')).toBe(true);
    expect(can('ATTENDANT', 'inventory.view')).toBe(false);
    expect(can('KITCHEN', 'inventory.view')).toBe(false);
    expect(hasPermission('ADMIN', 'staff.delete')).toBe(true);
    expect(hasPermission('SUPERVISOR', 'staff.delete')).toBe(false);
  });

  it('canModifyStaff: manager can manage staff but never admin accounts', () => {
    const manager = { id: 'm1', role: 'MANAGER' };
    const admin = { id: 'a1', role: 'ADMIN' };
    const cashier = { id: 'c1', role: 'CASHIER' };
    expect(canModifyStaff(manager, cashier)).toBe(true);
    expect(canModifyStaff(manager, cashier, { action: 'delete' })).toBe(true);
    expect(canModifyStaff(manager, admin)).toBe(false);
    expect(canModifyStaff(manager, admin, { action: 'suspend' })).toBe(false);
    expect(canModifyStaff(manager, admin, { action: 'delete' })).toBe(false);
    expect(canModifyStaff(manager, { id: 's1', role: 'SUPER_ADMIN', isSuperAdmin: true })).toBe(false);
    expect(canModifyStaff({ id: 'a2', role: 'ADMIN' }, admin)).toBe(true);
  });

  it('canModifyStaff: promotion and self role changes are blocked for managers', () => {
    const manager = { id: 'm1', role: 'MANAGER' };
    const cashier = { id: 'c1', role: 'CASHIER' };
    expect(canModifyStaff(manager, cashier, { newRole: 'ADMIN' })).toBe(false);
    expect(canModifyStaff(manager, cashier, { newRole: 'SUPER_ADMIN' })).toBe(false);
    expect(canModifyStaff(manager, cashier, { newRole: 'ATTENDANT' })).toBe(true);
    expect(canModifyStaff(manager, manager, { newRole: 'ADMIN' })).toBe(false);
    expect(canModifyStaff(manager, manager, { newRole: 'CASHIER' })).toBe(false);
    expect(canModifyStaff(manager, manager, { newRole: 'MANAGER' })).toBe(true);
    expect(canModifyStaff({ id: 'a1', role: 'ADMIN' }, cashier, { newRole: 'ADMIN' })).toBe(true);
  });

  it('canModifyStaff: self suspend/delete and other roles are always blocked', () => {
    const admin = { id: 'a1', role: 'ADMIN' };
    expect(canModifyStaff(admin, admin, { action: 'delete' })).toBe(false);
    expect(canModifyStaff(admin, admin, { action: 'suspend' })).toBe(false);
    expect(canModifyStaff({ id: 'c1', role: 'CASHIER' }, { id: 'c2', role: 'CASHIER' })).toBe(false);
    expect(canModifyStaff(null, { id: 'c1', role: 'CASHIER' })).toBe(false);
  });
});
