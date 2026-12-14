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

describe('car wash cashier defaults', () => {
  const carwashCashier = { role: 'CASHIER', assignedUnits: ['CARWASH'] };
  const retailCashier = { role: 'CASHIER', assignedUnits: ['STORE'] };

  it('identifies the pseudo-role only for CARWASH-assigned cashiers', () => {
    expect(effectiveRoleKey('CASHIER', ['CARWASH'])).toBe('CASHIER_CARWASH');
    expect(effectiveRoleKey('CASHIER', ['STORE'])).toBe('CASHIER');
    expect(effectiveRoleKey('MANAGER', ['CARWASH'])).toBe('MANAGER');
  });

  it('grants manage on attendant performance/commissions/payouts/rates and hides services/queue for car wash cashier', () => {
    expect(resolveFeatureAccess(carwashCashier, 'carwash.attendant_performance')).toBe('manage');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.commissions')).toBe('manage');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.commission_payouts')).toBe('manage');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.commission_rates')).toBe('manage');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.queue')).toBe('none');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.services')).toBe('none');
  });

  it('keeps car wash cashier out of retail/lounge inventory, costs, finance, fraud, reports, staff', () => {
    for (const key of ['inventory', 'inventory.cost_prices', 'inventory.delete', 'petty_cash_finance', 'fraud_security', 'staff_registry', 'suppliers']) {
      expect(resolveFeatureAccess(carwashCashier, key)).toBe('none');
    }
    // falls back to CASHIER defaults for shared features
    expect(resolveFeatureAccess(carwashCashier, 'dashboard')).toBe('view');
    expect(resolveFeatureAccess(carwashCashier, 'sales_history')).toBe('view');
    expect(resolveFeatureAccess(carwashCashier, 'pos')).toBe('manage');
  });

  it('does not grant carwash features to retail/lounge cashiers', () => {
    for (const key of ['carwash.queue', 'carwash.attendant_performance', 'carwash.commissions', 'carwash.commission_rates', 'carwash.commission_payouts', 'carwash.services']) {
      expect(resolveFeatureAccess(retailCashier, key)).toBe('none');
    }
  });

  it('admin can revoke a car-wash-cashier feature via override', () => {
    expect(resolveFeatureAccess(carwashCashier, 'carwash.commission_rates', { overrides: { 'carwash.commission_rates': 'none' } })).toBe('none');
    expect(resolveFeatureAccess(carwashCashier, 'carwash.commissions', { overrides: { 'carwash.commissions': 'view' } })).toBe('view');
  });
});

describe('featureForPath', () => {
  it('maps specific paths before general ones', () => {
    expect(featureForPath('/attendants')).toBe('carwash.attendant_performance');
    expect(featureForPath('/admin/action-log')).toBe('admin.action_log');
    expect(featureForPath('/admin/carwash-services')).toBe('carwash.services');
    expect(featureForPath('/reports/fraud')).toBe('fraud_security');
    expect(featureForPath('/carwash/pos')).toBe('pos');
    expect(featureForPath('/carwash')).toBe('carwash.queue');
    expect(featureForPath('/unknown-page')).toBeNull();
  });
});
