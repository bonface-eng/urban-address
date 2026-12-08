import { describe, expect, it } from 'vitest';
import {
  commitCartItemsWithDepartment,
  normalizeCartItemsDepartment,
  resolvePosProductDepartment,
} from './order-department';
import type { OrderItem } from '@/lib/types';

describe('POS order department helpers', () => {
  it('resolves LOUNGE department for Lounge catalog products even when department field is omitted', () => {
    expect(resolvePosProductDepartment({ unit: 'LOUNGE' }, 'LOUNGE')).toBe('LOUNGE');
    expect(resolvePosProductDepartment({ unit: 'LOUNGE', department: 'LOUNGE' }, 'LOUNGE')).toBe('LOUNGE');
    expect(resolvePosProductDepartment({ unit: 'STORE', department: 'STORE' }, 'LOUNGE')).toBeNull();
    expect(resolvePosProductDepartment({ unit: 'LOUNGE', department: 'STORE' }, 'LOUNGE')).toBeNull();
  });

  it('separates STORE and AUTO_ACCESSORIES departments within the STORE station', () => {
    expect(resolvePosProductDepartment({ unit: 'STORE', department: 'STORE' }, 'STORE', 'STORE')).toBe('STORE');
    expect(resolvePosProductDepartment({ unit: 'STORE' }, 'STORE', 'STORE')).toBe('STORE');
    expect(
      resolvePosProductDepartment({ unit: 'STORE', department: 'AUTO_ACCESSORIES' }, 'STORE', 'STORE')
    ).toBeNull();
    expect(
      resolvePosProductDepartment({ unit: 'STORE', department: 'AUTO_ACCESSORIES' }, 'STORE', 'AUTO_ACCESSORIES')
    ).toBe('AUTO_ACCESSORIES');
  });

  it('normalizes legacy cart items from sessionStorage without losing existing fields', () => {
    const legacyCart: OrderItem[] = [
      {
        productId: 'l1',
        name: 'Espresso',
        price: 250,
        quantity: 2,
        category: 'Drinks',
        status: 'DRAFT',
      },
    ];
    const normalized = normalizeCartItemsDepartment(legacyCart, 'LOUNGE');
    expect(normalized).toEqual([
      {
        productId: 'l1',
        department: 'LOUNGE',
        name: 'Espresso',
        price: 250,
        quantity: 2,
        category: 'Drinks',
        status: 'DRAFT',
      },
    ]);
  });

  it('stamps authoritative department and COMMITTED status on Hold Order payload items', () => {
    const cart: OrderItem[] = [
      {
        productId: 'l1',
        name: 'Chicken Wings',
        price: 900,
        quantity: 1,
        category: 'Food',
        status: 'DRAFT',
      },
    ];
    expect(commitCartItemsWithDepartment(cart, 'LOUNGE')).toEqual([
      {
        productId: 'l1',
        department: 'LOUNGE',
        name: 'Chicken Wings',
        price: 900,
        quantity: 1,
        category: 'Food',
        status: 'COMMITTED',
      },
    ]);
  });
});
