/**
 * Actual stock value at cost: SUM(quantityInStock x costPrice) over the
 * active (non-archived) stocked items — no selling price, markup, discounts
 * or estimates. This is the real money tied up in stock on hand.
 *
 * - Items with missing/null/zero cost price contribute 0 and are counted in
 *   missingCostCount (callers surface this so staff can fix the data rather
 *   than silently under-reporting).
 * - Negative or null quantities are treated as 0.
 * - Car Wash service rows and track_stock === false rows carry no physical
 *   stock and always contribute 0 (mirrors the Inventory page item set).
 * - Archived items are excluded.
 * - DB numeric/decimal columns may arrive as strings, so inputs are parsed
 *   explicitly; accumulation is in integer cents (no float drift).
 */
import { fromMinorUnits, toMinorUnits } from './money';

export interface ActualStockValueItem {
  unit?: string | null;
  archived?: boolean | null;
  track_stock?: boolean | null;
  stockLevel?: number | string | null;
  stock_level?: number | string | null;
  costPrice?: number | string | null;
  cost_price?: number | string | null;
}

export interface ActualStockValueResult {
  /** Total value of stock on hand at cost (KES, 2dp). */
  total: number;
  /** Stocked items (qty > 0) with no usable cost price. */
  missingCostCount: number;
}

function parseNumeric(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function calculateActualStockValue(
  items: readonly ActualStockValueItem[],
): ActualStockValueResult {
  let cents = 0;
  let missingCostCount = 0;

  for (const item of items) {
    if (item.archived) continue;
    if (item.unit === 'CARWASH' || item.track_stock === false) continue;

    const qty = parseNumeric(item.stockLevel ?? item.stock_level);
    if (qty === null || qty <= 0) continue;

    const cost = parseNumeric(item.costPrice ?? item.cost_price);
    if (cost === null || cost <= 0) {
      missingCostCount += 1;
      continue;
    }

    cents += toMinorUnits(cost * qty);
  }

  return { total: fromMinorUnits(cents), missingCostCount };
}
