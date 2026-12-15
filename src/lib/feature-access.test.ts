import { describe, expect, it } from 'vitest';
import {
  effectiveRoleKey,
  featureForPath,
  hasFeatureAccess,
  resolveFeatureAccess,
} from './feature-access';

describe('feature access resolution order', () => {
  it('admin/manager/super always manage everything (locked)', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'MANAGER']) {
      expect(resolveFeatureAccess({ role }, 'carwash.commissions')).toBe('manage');
      expect(resolveFeatureAccess({ role }, 'inventory.cost_prices')).toBe('manage');
    }
    // Overrides can never lock admins/managers out.
    expect(resolveFeatureAccess({ role: 'MANAGER' }, 'inventory', { overrides: { inventory: 'none' } })).toBe('manage');
    expect(resolveFeatureAccess({ role: 'ADMIN' }, 'staff_registry', { overrides: { staff_registry: 'none' } })).toBe('manage');
  });

  it('applies per-user override over role default', () => {
    const cashier = { role: 'CASHIER', userId: 'u1' };
    expect(resolveFeatureAccess(cashier, 'inventory')).toBe('none');
    expect(resolveFeatureAccess(cashier, 'inventory', { overrides: { inventory: 'view' } })).toBe('view');
    expect(resolveFeatureAccess({ role: 'STOREKEEPER' }, 'inventory', { overrides: { inventory: 'none' } })).toBe('none');
  });

  it('falls back to role default, then none', () => {
    expect(resolveFeatureAccess({ role: 'STOREKEEPER' }, 'suppliers')).toBe('manage');
    expect(resolveFeatureAccess({ role: 'KITCHEN' }, 'kds')).toBe('manage');
    expect(resolveFeatureAccess({ role: 'KITCHEN' }, 'dashboard')).toBe('none');
    expect(resolveFeatureAccess({ role: 'ATTENDANT' }, 'inventory')).toBe('none');
    expect(resolveFeatureAccess({ role: 'CLIENT' }, 'dashboard')).toBe('none');
    expect(resolveFeatureAccess({ role: 'UNKNOWN' }, 'dashboard')).toBe('none');
  });

  it('denies suspended/disabled accounts everything', () => {
    expect(resolveFeatureAccess({ role: 'MANAGER', status: 'suspended' }, 'dashboard')).toBe('none');
    expect(resolveFeatureAccess({ role: 'ADMIN', disabled: true }, 'inventory')).toBe('none');
    expect(hasFeatureAccess({ role: 'CASHIER', status: 'deleted' }, 'pos', 'view')).toBe(false);
  });
});

describe('empty workspace error prevention', () => {
  // CASHIER + CARWASH assignedUnits should resolve to CASHIER_CARWASH with full features
  it('CASHIER with CARWASH assignedUnits gets carwash features', () => {
    const cashierCarwash = { role: 'CASHIER', assignedUnits: ['CARWASH'] };
    expect(resolveFeatureAccess(cashierCarwash, 'carwash.attendant_performance')).toBe('manage');
    expect(resolveFeatureAccess(cashierCarwash, 'carwash.commissions')).toBe('manage');
    expect(resolveFeatureAccess(cashierCarwash, 'carwash.commission_rates')).toBe('manage');
    expect(resolveFeatureAccess(cashierCarwash, 'carwash.commission_payouts')).toBe('manage');
  });

  // CASHIER without CARWASH should still have baseline features
  it('CASHIER without CARWASH assignedUnits gets baseline features', () => {
    const cashierNoCarwash = { role: 'CASHIER', assignedUnits: [] };
    // Should have baseline: dashboard, settings, pos, kds, sales_history, customers, petty_cash_finance
    expect(resolveFeatureAccess(cashierNoCarwash, 'dashboard')).toBe('view');
    expect(resolveFeatureAccess(cashierNoCarwash, 'settings')).toBe('view');
    expect(resolveFeatureAccess(cashierNoCarwash, 'pos')).toBe('manage');
    expect(resolveFeatureAccess(cashierNoCarwash, 'kds')).toBe('view');
    expect(resolveFeatureAccess(cashierNoCarwash, 'sales_history')).toBe('view');
    expect(resolveFeatureAccess(cashierNoCarwash, 'customers')).toBe('view');
    expect(resolveFeatureAccess(cashierNoCarwash, 'petty_cash_finance')).toBe('view');
    // Should NOT have carwash features
    expect(resolveFeatureAccess(cashierNoCarwash, 'carwash.attendant_performance')).toBe('none');
  });

  // Mixed-case role should be normalized
  it('mixed-case role is normalized by effectiveRoleKey', () => {
    expect(effectiveRoleKey('cashier', ['CARWASH'])).toBe('CASHIER_CARWASH');
    expect(effectiveRoleKey('CASHIER', ['carwash'])).toBe('CASHIER_CARWASH');
    expect(effectiveRoleKey('cashier ', ['CARWASH'])).toBe('CASHIER_CARWASH');
  });

  // Empty assignedUnits should still get baseline
  it('empty assignedUnits gets baseline features for CASHIER', () => {
    const cashierEmptyUnits = { role: 'CASHIER', assignedUnits: [] };
    expect(resolveFeatureAccess(cashierEmptyUnits, 'dashboard')).toBe('view');
    expect(resolveFeatureAccess(cashierEmptyUnits, 'settings')).toBe('view');
  });

  // Override revoke of carwash features should work correctly
  it('override revoke of carwash features is respected', () => {
    const cashierCarwash = { role: 'CASHIER', assignedUnits: ['CARWASH'] };
    expect(resolveFeatureAccess(cashierCarwash, 'carwash.attendant_performance', {
      overrides: { 'carwash.attendant_performance': 'none' }
    })).toBe('none');
    // But baseline features should still be available
    expect(resolveFeatureAccess(cashierCarwash, 'dashboard', {
      overrides: { 'carwash.attendant_performance': 'none' }
    })).toBe('view');
  });

  // Baseline: Dashboard and Settings should always be available for CASHIER
  it('baseline Dashboard and Settings are always available for CASHIER', () => {
    const cashier = { role: 'CASHIER' };
    expect(resolveFeatureAccess(cashier, 'dashboard')).toBe('view');
    expect(resolveFeatureAccess(cashier, 'settings')).toBe('view');
  });

  // Staff with invalid role should get no staff features
  it('invalid role gets no staff workspace features', () => {
    expect(resolveFeatureAccess({ role: 'INVALID' }, 'dashboard')).toBe('none');
    expect(resolveFeatureAccess({ role: 'INVALID' }, 'settings')).toBe('none');
  });

  // Staff with unsupported role should be handled safely
  it('unsupported role gets no staff workspace features', () => {
    expect(resolveFeatureAccess({ role: 'UNKNOWN_ROLE' }, 'dashboard')).toBe('none');
  });
});