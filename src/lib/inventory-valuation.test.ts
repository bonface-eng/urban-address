import { describe, expect, it } from 'vitest';
import {
  calculateItemStockValueAtCost,
  calculateStockValuation,
  formatKesAmount,
} from './inventory-valuation';

describe('calculateStockValuation', () => {
  it('values normal items at cost x quantity', () => {
    const result = calculateStockValuation([
      { id: 'a', unit: 'STORE', costPrice: 100, stockLevel: 5, price: 150 },
      { id: 'b', unit: 'LOUNGE', costPrice: 250.5, stockLevel: 2, price: 400 },
    ]);
    expect(result.stockValueAtCost).toBe(1001); // 500 + 501
    expect(result.totalQuantity).toBe(7);
    expect(result.missingCostCount).toBe(0);
    expect(result.costedItemCount).toBe(2);
  });

  it('treats null/undefined/zero cost as 0 and flags the items', () => {
    const result = calculateStockValuation([
      { id: 'null-cost', unit: 'STORE', costPrice: null, stockLevel: 10, price: 200 },
      { id: 'zero-cost', unit: 'STORE', costPrice: 0, stockLevel: 3, price: 200 },
      { id: 'undef-cost', unit: 'STORE', stockLevel: 1, price: 200 },
      { id: 'costed', unit: 'STORE', costPrice: 50, stockLevel: 2, price: 200 },
    ]);
    expect(result.stockValueAtCost).toBe(100);
    expect(result.missingCostCount).toBe(3);
    expect(result.missingCostItemIds).toEqual(['null-cost', 'zero-cost', 'undef-cost']);
  });

  it('excludes archived items from valuation', () => {
    const result = calculateStockValuation([
      { id: 'arch', unit: 'STORE', costPrice: 100, stockLevel: 10, price: 150, archived: true },
      { id: 'live', unit: 'STORE', costPrice: 100, stockLevel: 2, price: 150 },
    ]);
    expect(result.stockValueAtCost).toBe(200);
    expect(result.archivedCount).toBe(1);
    expect(result.itemCount).toBe(1);
  });

  it('treats negative quantities as 0 for valuation but flags them', () => {
    const result = calculateStockValuation([
      { id: 'neg', unit: 'LOUNGE', costPrice: 300, stockLevel: -4, price: 350 },
      { id: 'pos', unit: 'LOUNGE', costPrice: 300, stockLevel: 1, price: 350 },
    ]);
    expect(result.stockValueAtCost).toBe(300);
    expect(result.negativeQuantityCount).toBe(1);
    expect(result.totalQuantity).toBe(1);
  });

  it('handles decimals without floating-point drift, including string DB numerics', () => {
    const result = calculateStockValuation([
      { id: 'd1', unit: 'STORE', costPrice: '19.99', stockLevel: '3', price: '29.99' },
      { id: 'd2', unit: 'STORE', cost_price: 0.1, stock_level: 3, selling_price: 0.2 },
    ]);
    expect(result.stockValueAtCost).toBe(60.27); // 59.97 + 0.30
    expect(calculateItemStockValueAtCost({ unit: 'STORE', costPrice: 19.99, stockLevel: 3 })).toBe(59.97);
  });

  it('handles large numbers and an empty list', () => {
    const large = calculateStockValuation([
      { id: 'big', unit: 'STORE', costPrice: 99999.99, stockLevel: 20000, price: 150000 },
    ]);
    expect(large.stockValueAtCost).toBe(1999999800);

    const empty = calculateStockValuation([]);
    expect(empty.stockValueAtCost).toBe(0);
    expect(empty.itemCount).toBe(0);
    expect(empty.grossMarginPercent).toBeNull();
  });

  it('contributes 0 for Car Wash services and untracked rows', () => {
    const result = calculateStockValuation([
      { id: 'svc', unit: 'CARWASH', costPrice: 500, stockLevel: 999999, price: 1000 },
      { id: 'untracked', unit: 'STORE', track_stock: false, costPrice: 500, stockLevel: 999999, price: 1000 },
      { id: 'stock', unit: 'CARWASH', department: 'CARWASH', costPrice: undefined, stockLevel: 0, price: 1000 },
    ]);
    expect(result.stockValueAtCost).toBe(0);
    expect(result.missingCostCount).toBe(0);
  });

  it('calculates margin only from items with both cost and selling price', () => {
    const result = calculateStockValuation([
      { id: 'with-margin', unit: 'STORE', costPrice: 800, stockLevel: 1, price: 1000 },
      { id: 'no-cost', unit: 'STORE', costPrice: 0, stockLevel: 5, price: 1000 },
      { id: 'no-price', unit: 'STORE', costPrice: 100, stockLevel: 1, price: null },
    ]);
    expect(result.grossMarginPercent).toBe(20); // (1000-800)/1000
    expect(result.marginBasisItemCount).toBe(1);
    expect(result.marginBasisRetailValue).toBe(1000);
    expect(result.marginBasisCostValue).toBe(800);
    expect(result.stockValueAtCost).toBe(900);
  });

  it('returns null margin (not a misleading 100%) when no item has a cost', () => {
    const result = calculateStockValuation([
      { id: 'x', unit: 'STORE', costPrice: 0, stockLevel: 10, price: 500 },
    ]);
    expect(result.grossMarginPercent).toBeNull();
    expect(result.stockValueAtCost).toBe(0);
  });

  it('flags items where cost exceeds the selling price', () => {
    const result = calculateStockValuation([
      { id: 'loss', unit: 'STORE', costPrice: 1200, stockLevel: 2, price: 1000 },
      { id: 'ok', unit: 'STORE', costPrice: 500, stockLevel: 1, price: 1000 },
    ]);
    expect(result.costExceedsSellingCount).toBe(1);
    expect(result.stockValueAtCost).toBe(2900);
    expect(result.grossMarginPercent).toBe(3.33); // (3000-2900)/3000 x 100
  });
});

describe('formatKesAmount', () => {
  it('formats the full amount without truncation', () => {
    expect(formatKesAmount(2000000.5)).toBe('KES 2,000,000.50');
    expect(formatKesAmount(883)).toBe('KES 883.00');
  });
});
