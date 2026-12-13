import { describe, expect, it } from 'vitest';
import { can, hasPermission, isFullAdminRole, type AppAction } from './permissions';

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

  it('never grants destructive or admin-only actions to non-admin roles', () => {
    const destructive: AppAction[] = ['inventory.delete', 'services.delete', 'staff.manage', 'staff.suspend', 'staff.delete', 'admin.actionLog.view'];
    for (const role of ['MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN', 'CLIENT', '', null]) {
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
});
