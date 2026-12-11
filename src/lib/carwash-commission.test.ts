import { describe, expect, it } from 'vitest';
import { calculateCarwashCommissions } from './carwash-commission';

describe('calculateCarwashCommissions', () => {
  it('uses each service rate and apportions a ticket discount by line value', () => {
    const result = calculateCarwashCommissions([
      { lineItemId: 'std', serviceName: 'STD', price: 500, quantity: 1, ratePercent: 30 },
      { lineItemId: 'carpet', serviceName: 'Carpet', price: 500, quantity: 1, ratePercent: 10 },
    ], 900);
    expect(result.lines.map(line => [line.baseAmount, line.commissionAmount])).toEqual([[450, 135], [450, 45]]);
    expect(result.total).toBe(180);
  });

  it('caps paid base at subtotal and handles zero, negative, and invalid input safely', () => {
    expect(calculateCarwashCommissions([
      { lineItemId: 'suv', serviceName: 'SUV', price: 100, quantity: 1, ratePercent: 150 },
    ], 200).total).toBe(100);
    expect(calculateCarwashCommissions([
      { lineItemId: 'zero', serviceName: 'Zero', price: -4, quantity: 1, ratePercent: 20 },
    ], -8).total).toBe(0);
  });

  it('rounds each line commission to cents consistently', () => {
    const result = calculateCarwashCommissions([
      { lineItemId: 'round', serviceName: 'Round', price: 0.05, quantity: 1, ratePercent: 10 },
    ], 0.05);
    expect(result.lines[0].commissionAmount).toBe(0.01);
  });
});
