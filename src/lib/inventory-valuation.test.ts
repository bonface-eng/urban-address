import { describe, expect, it } from 'vitest';
import { calculateActualStockValue } from './inventory-valuation';

describe('calculateActualStockValue', () => {
  it('returns 0 for an empty list', () => {
    expect(calculateActualStockValue([])).toEqual({ total: 0, missingCostCount: 0 });
  });

  it('sums quantity x cost price for normal items', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: 5, costPrice: 100 },
      { unit: 'LOUNGE', stockLevel: 2, costPrice: 250.5 },
    ]);
    expect(result.total).toBe(1001); // 500 + 501
    expect(result.missingCostCount).toBe(0);
  });

  it('excludes items with missing or zero cost and counts them', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: 10, costPrice: null },
      { unit: 'STORE', stockLevel: 3, costPrice: 0 },
      { unit: 'STORE', stockLevel: 1 }, // undefined cost
      { unit: 'STORE', stockLevel: 2, costPrice: 50 },
    ]);
    expect(result.total).toBe(100);
    expect(result.missingCostCount).toBe(3);
  });

  it('treats zero, negative and null quantities as 0', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: 0, costPrice: 300 },
      { unit: 'STORE', stockLevel: -4, costPrice: 300 },
      { unit: 'STORE', stockLevel: null, costPrice: 300 },
      { unit: 'STORE', stockLevel: 1, costPrice: 300 },
    ]);
    expect(result.total).toBe(300);
    expect(result.missingCostCount).toBe(0);
  });

  it('handles decimals and string DB numerics without float drift', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: '3', costPrice: '19.99' },
      { unit: 'STORE', stock_level: 3, cost_price: 0.1 },
    ]);
    expect(result.total).toBe(60.27); // 59.97 + 0.30
  });

  it('excludes archived and Car Wash service rows', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: 10, costPrice: 100, archived: true },
      { unit: 'CARWASH', stockLevel: 999999, costPrice: 500 },
      { unit: 'STORE', track_stock: false, stockLevel: 999999, costPrice: 500 },
      { unit: 'STORE', stockLevel: 2, costPrice: 100 },
    ]);
    expect(result.total).toBe(200);
    expect(result.missingCostCount).toBe(0);
  });

  it('does not count missing cost for out-of-stock items', () => {
    const result = calculateActualStockValue([
      { unit: 'STORE', stockLevel: 0, costPrice: null },
      { unit: 'STORE', stockLevel: 4, costPrice: 25 },
    ]);
    expect(result.total).toBe(100);
    expect(result.missingCostCount).toBe(0);
  });
});
