import { describe, expect, it } from 'vitest';
import { applyDiscount, calculateCartTotal, calculateLineTotal, calculatePercentageAmount, sumMoney, toMinorUnits } from './money';

describe('KES money calculations', () => {
  it('sums rounded line totals without floating point drift', () => {
    expect(calculateCartTotal([{ price: 0.1, quantity: 3 }, { price: 0.2, quantity: 3 }])).toBe(0.9);
    expect(calculateLineTotal(19.99, 3)).toBe(59.97);
  });

  it('supports percentage and fixed discounts without allowing a negative total', () => {
    expect(calculatePercentageAmount(1550, 10)).toBe(155);
    expect(calculatePercentageAmount(1550, 0)).toBe(0);
    expect(calculatePercentageAmount(1_000_000, 12.5)).toBe(125_000);
    expect(applyDiscount(1550, 250)).toBe(1300);
    expect(applyDiscount(100, 100)).toBe(0);
    expect(() => applyDiscount(100, 100.01)).toThrow(/cannot exceed/i);
    expect(() => calculatePercentageAmount(100, 101)).toThrow(/between 0 and 100/i);
    expect(() => calculatePercentageAmount(-1, 10)).toThrow(/non-negative/i);
  });

  it('validates non-finite money values and sums partial payments consistently', () => {
    expect(sumMoney([0.1, 0.2, 0.3])).toBe(0.6);
    expect(toMinorUnits(12.345)).toBe(1235);
    expect(() => toMinorUnits(Number.NaN)).toThrow(/finite/i);
  });

  it('rejects invalid prices and quantities', () => {
    expect(() => calculateLineTotal(-1, 1)).toThrow(/price/i);
    expect(() => calculateLineTotal(1, 0)).toThrow(/quantity/i);
  });
});
