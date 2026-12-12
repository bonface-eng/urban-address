/** Money helpers for KES amounts. Calculations are accumulated in cents. */
export interface PricedQuantity {
  price: number;
  quantity: number;
}

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) throw new Error('Money amount must be finite.');
  return Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
}

export function fromMinorUnits(amount: number): number {
  if (!Number.isSafeInteger(amount)) throw new Error('Money total exceeds the safe range.');
  return amount / 100;
}

export function sumMoney(amounts: number[]): number {
  return fromMinorUnits(amounts.reduce((sum, amount) => sum + toMinorUnits(amount), 0));
}

export function calculateLineTotal(price: number, quantity: number): number {
  if (!Number.isFinite(price) || price < 0) throw new Error('Price must be a finite, non-negative amount.');
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be a finite, positive amount.');
  return fromMinorUnits(toMinorUnits(price * quantity));
}

/** Round each displayed/saved line once, then sum the rounded lines. */
export function calculateCartTotal(items: PricedQuantity[]): number {
  return fromMinorUnits(items.reduce((sum, item) => sum + toMinorUnits(calculateLineTotal(item.price, item.quantity)), 0));
}

export function calculatePercentageAmount(amount: number, percentage: number): number {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Discount base must be a finite, non-negative amount.');
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    throw new Error('Percentage must be between 0 and 100.');
  }
  return fromMinorUnits(toMinorUnits(amount * percentage / 100));
}

export function applyDiscount(subtotal: number, discount: number): number {
  const subtotalMinor = toMinorUnits(subtotal);
  const discountMinor = toMinorUnits(discount);
  if (subtotalMinor < 0 || discountMinor < 0 || discountMinor > subtotalMinor) {
    throw new Error('Discount must be non-negative and cannot exceed the subtotal.');
  }
  return fromMinorUnits(subtotalMinor - discountMinor);
}
