/**
 * Shared stock valuation at COST.
 *
 * Single source of truth for inventory valuation used by the Inventory page,
 * Business Reports, Dashboard and stock-report exports/PDF.
 *
 * Formula: stockValueAtCost = SUM(costPrice x quantityOnHand)
 * - only active (non-archived) items are valued;
 * - negative or missing quantities are treated as 0 for valuation (counted
 *   in the data-quality flags);
 * - null/undefined/zero cost contributes 0 and is counted in missingCostCount
 *   (callers surface this count so staff can fix the underlying records —
 *   values are never invented or filled in here);
 * - Car Wash service rows and rows with track_stock === false carry no
 *   physical stock and always contribute 0.
 *
 * All arithmetic is accumulated in integer minor units (cents) to avoid
 * floating-point drift. DB numeric/decimal columns may arrive as strings,
 * so every numeric input is parsed explicitly.
 */
import { fromMinorUnits, toMinorUnits } from './money';

export interface ValuableInventoryItem {
  id?: string | null;
  name?: string | null;
  unit?: string | null;
  department?: string | null;
  archived?: boolean | null;
  track_stock?: boolean | null;
  costPrice?: number | string | null;
  cost_price?: number | string | null;
  price?: number | string | null;
  selling_price?: number | string | null;
  stockLevel?: number | string | null;
  stock_level?: number | string | null;
  category?: string | null;
}

export interface StockValuation {
  /** Total value of stock on hand at cost (KES, 2dp). */
  stockValueAtCost: number;
  /** Sum of positive quantities for valued (non-service, non-archived) items. */
  totalQuantity: number;
  /** Active, non-archived items considered (including services). */
  itemCount: number;
  /** Items with a recorded cost price > 0. */
  costedItemCount: number;
  /** Active stocked items with missing/null/zero cost (contribute 0). */
  missingCostCount: number;
  /** Ids of items missing a cost price, for targeted fixes. */
  missingCostItemIds: string[];
  /** Active stocked items with a negative recorded quantity. */
  negativeQuantityCount: number;
  /** Active stocked items whose cost price exceeds the selling price. */
  costExceedsSellingCount: number;
  /** Archived items in the input (excluded from valuation). */
  archivedCount: number;
  /**
   * Gross margin % = (selling - cost) / selling x 100, calculated ONLY from
   * items that have both a valid cost (> 0) and a valid selling price (> 0)
   * with stock on hand. Null when no such items exist — callers must show a
   * "missing cost data" note instead of a misleading percentage.
   */
  grossMarginPercent: number | null;
  /** Number of items the margin percentage is based on. */
  marginBasisItemCount: number;
  /** Retail (selling-price) value of just the margin-basis items. */
  marginBasisRetailValue: number;
  /** Cost value of just the margin-basis items. */
  marginBasisCostValue: number;
  /** Stock value at cost grouped by category (active stocked items only). */
  categoryValuesAtCost: Record<string, number>;
}

function parseNumeric(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isServiceLike(item: ValuableInventoryItem): boolean {
  return item.unit === 'CARWASH' || item.track_stock === false;
}

/** Cost value (KES) of a single item at cost; negative/missing qty or cost => 0. */
export function calculateItemStockValueAtCost(item: ValuableInventoryItem): number {
  if (item.archived || isServiceLike(item)) return 0;
  const qty = parseNumeric(item.stockLevel ?? item.stock_level);
  const cost = parseNumeric(item.costPrice ?? item.cost_price);
  if (qty === null || qty <= 0 || cost === null || cost <= 0) return 0;
  return fromMinorUnits(toMinorUnits(cost * qty));
}

export function calculateStockValuation(items: readonly ValuableInventoryItem[]): StockValuation {
  let itemCount = 0;
  let costedItemCount = 0;
  let negativeQuantityCount = 0;
  let costExceedsSellingCount = 0;
  let archivedCount = 0;
  let totalQuantity = 0;
  let totalCents = 0;
  let marginBasisCents = 0;
  let marginRetailCents = 0;
  let marginBasisItemCount = 0;
  const missingCostItemIds: string[] = [];
  const categoryCents: Record<string, number> = {};

  for (const item of items) {
    if (item.archived) {
      archivedCount += 1;
      continue;
    }
    itemCount += 1;
    if (isServiceLike(item)) continue;

    const qty = parseNumeric(item.stockLevel ?? item.stock_level);
    const cost = parseNumeric(item.costPrice ?? item.cost_price);
    const selling = parseNumeric(item.price ?? item.selling_price);

    if (qty !== null && qty < 0) negativeQuantityCount += 1;

    const hasStock = qty !== null && qty > 0;
    const hasCost = cost !== null && cost > 0;

    if (hasCost) costedItemCount += 1;
    if (!hasCost) missingCostItemIds.push(String(item.id ?? item.name ?? 'unknown'));
    if (hasCost && selling !== null && selling > 0 && cost !== null && cost > selling) {
      costExceedsSellingCount += 1;
    }

    if (!hasStock) continue;
    totalQuantity += qty as number;

    if (!hasCost) continue;
    const lineCents = toMinorUnits((cost as number) * (qty as number));
    totalCents += lineCents;
    const category = item.category ?? 'Uncategorised';
    categoryCents[category] = (categoryCents[category] ?? 0) + lineCents;

    if (selling !== null && selling > 0) {
      marginBasisItemCount += 1;
      marginBasisCents += lineCents;
      marginRetailCents += toMinorUnits(selling * (qty as number));
    }
  }

  const grossMarginPercent = marginBasisItemCount > 0 && marginRetailCents > 0
    ? Math.round(((marginRetailCents - marginBasisCents) / marginRetailCents) * 10000) / 100
    : null;

  const categoryValuesAtCost: Record<string, number> = {};
  for (const [category, cents] of Object.entries(categoryCents)) {
    categoryValuesAtCost[category] = fromMinorUnits(cents);
  }

  return {
    stockValueAtCost: fromMinorUnits(totalCents),
    totalQuantity,
    itemCount,
    costedItemCount,
    missingCostCount: missingCostItemIds.length,
    missingCostItemIds,
    negativeQuantityCount,
    costExceedsSellingCount,
    archivedCount,
    grossMarginPercent,
    marginBasisItemCount,
    marginBasisRetailValue: fromMinorUnits(marginRetailCents),
    marginBasisCostValue: fromMinorUnits(marginBasisCents),
    categoryValuesAtCost,
  };
}

/** Format a KES amount in full (no truncation), e.g. "KES 2,000,000.50". */
export function formatKesAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `KES ${safe.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
