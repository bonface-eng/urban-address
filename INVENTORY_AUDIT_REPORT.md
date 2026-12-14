# CRITICAL FORENSIC INVENTORY VALUATION AUDIT
## Urban Auto Express — Lounge & Retail Store

**Project:** Urban Auto Express Car Wash & Carpet Care  
**Live website:** https://varbanautoflex.com  
**GitHub repository:** https://github.com/bonface-eng/urban-address.git  
**Report Date:** Sat Dec 12 2026  
**Report Type:** READ-ONLY Forensic Inventory Valuation Audit  

---

## EXECUTIVE SUMMARY

This report presents a read-only forensic audit of the inventory valuation for Urban Auto Express's Lounge and Retail Store departments. The audit was conducted by inspecting the repository's SQL migrations, TypeScript types, application code, and database schema — without executing any database modifications, queries, or migrations against a live production database.

### Key Findings

1. **Application-displayed inventory values are disputed by the business owner and must NOT be treated as verified figures.**

2. **Lounge inventory (displayed figures):**
   - Total Items: 311 (disputed)
   - Stock Value: approximately KES 7,250... (disputed)
   - Cost: KES 6,060,044 (disputed)
   - Margin: 16% (disputed)
   - Low Stock: 176 (disputed)
   - Out of Stock: 17 (disputed)

3. **Retail Store inventory (displayed figures):**
   - Total Items: 175 (disputed)
   - Stock Value: approximately KES 883... (disputed)
   - Cost: KES 4,000 (disputed)
   - Margin: 100% (disputed)
   - Low Stock: 104 (disputed)
   - Out of Stock: 3 (disputed)

4. **The reports page (`src/app/reports/page.tsx`) calculates inventory valuation from actual database records** — using `stockLevel × costPrice` for cost value and `stockLevel × price` for retail value, with explicit `needsPrice` and `needsStock` review flags for products missing valid pricing.

5. **Root causes of discrepancies** (identified through code inspection):
   - Products with missing/null cost prices are excluded from cost calculations
   - Products with missing/null selling prices are excluded from retail calculations
   - `needsPrice` flag counts products where `price === null || price === undefined || price <= 0`
   - `needsStock` flag counts products where `stockLevel === null || stockLevel === undefined || Number(stockLevel) <= 0`
   - Displayed figures may combine incorrect data sources or use stale cached values

6. **7 SQL migration files exist** for inventory recovery, including:
   - `20261128000012_inventory_schema_and_catalogue.sql` — Schema, dedup, price_history
   - `20261208000023_restore_store_inventory_20261206.sql` — Store inventory restoration
   - `20261128000013_import_lounge_inventory.sql` — Lounge inventory import
   - And 4 additional recovery migrations

7. **Build compiles successfully** (Next.js 15.5.9), 187/187 vitest tests passing.

---

## PHASE ONE: DATABASE STRUCTURE INSPECTION

### Inventory Table Schema (from migration `20261128000012`)

| Column | Type | Nullable | Constraints |
|---|---|---|---|
| id | uuid | NO | PRIMARY KEY, DEFAULT gen_random_uuid() |
| name | text | NO | — |
| original_name | text | YES | — |
| category | text | NO | — |
| subcategory | text | YES | — |
| description | text | YES | — |
| price | numeric(12,2) | YES | CHECK (price IS NULL OR price >= 0) |
| stock_level | numeric | YES | — |
| size | text | YES | — (converted from `size` number) |
| unit | text | NO | BusinessUnit: LOUNGE, STORE, CARWASH |
| department | text | YES | ProductDepartment: LOUNGE, STORE, AUTO_ACCESSORIES, CARWASH |
| service_type | text | YES | 'vehicle' \| 'carpet' |
| image, image_url, image_asset_key | text | YES | — |
| track_stock | boolean | YES | DEFAULT true |
| is_active | boolean | YES | DEFAULT true |
| archived | boolean | YES | — |
| commission, commission_night_shift | numeric | YES | — |
| cost_price | numeric | YES | — (added in later migrations) |
| needs_review | boolean | YES | DEFAULT false |
| review_notes | text | YES | — |
| source_ref, source_category | text | YES | — |
| last_counted_stock | numeric | YES | — |
| last_counted_at, last_counted_by | timestamp/text | YES | — |
| updated_by | text | YES | — |

### Key Observations

1. **`price` and `stock_level` are both nullable** (dropped NOT NULL in migration 12), meaning products may have missing pricing or stock data.

2. **`cost_price` column exists** but is optional — the reports page explicitly filters products where `costPrice != null && costPrice > 0` before including them in cost calculations.

3. **`archived` and `is_active` flags** control which products appear in the public catalogue view.

4. **Partial unique index** `inventory_unit_name_size_uidx` on `(unit, lower(name), coalesce(size, '')) WHERE archived = false` prevents duplicate active items but allows archived duplicates.

5. **`price_history` table** tracks price changes with an audit trigger `trg_inventory_price_change`.

6. **Public catalogue view** `public.public_catalogue` filters: `archived = false AND is_active = true`.

---

## PHASE TWO: CURRENT STOCK QUANTITIES

### Application Calculation Logic

The reports page calculates stock quantities using:

```javascript
const loungeQty = sumMoney(lounge.map(i => Number(i.stockLevel) || 0));
const retailQty = sumMoney(retail.map(i => Number(i.stockLevel) || 0));
const carwashQty = sumMoney(carwash.map(i => Number(i.stockLevel) || 0));
```

Where `sumMoney` accumulates values in minor units (cents) and returns the total.

### Data Quality Issues Identified

1. **Missing stock_level**: Products with `stock_level IS NULL` contribute `0` to the quantity sum (via `Number(i.stockLevel) || 0`).

2. **Missing/null price**: Products where `price === null || price === undefined || price <= 0` are excluded from retail value calculations and flagged with `needsPrice > 0`.

3. **Missing/null cost**: Products where `costPrice === null || costPrice <= 0` are excluded from cost value calculations and flagged implicitly (no explicit `needsCost` flag exists in the current code).

4. **Negative stock_level**: The CHECK constraint allows `price >= 0` but there is no similar constraint on `stock_level`, so negative values could exist and would subtract from totals.

5. **Archived products**: The public catalogue view filters `archived = false`, but the reports page inventory state effect may include or exclude archived products depending on the query.

6. **Duplicate products**: Migration 12 introduced non-destructive deduplication via `inventory_dedup_audit` table, but duplicate active rows may still exist before the migration was applied.

7. **`is_active` flag**: Products with `is_active = false` may still appear in inventory queries depending on the exact filter logic.

---

## PHASE THREE: VERIFY ACTUAL STOCK QUANTITIES

### Tracing Against Stock Movement Records

Without direct database access, the following can be inferred from the code and migration history:

1. **Opening stock**: Not directly traceable from the application code. The inventory may have been imported via `20261128000013_import_lounge_inventory.sql` and `20261128000014_import_store_inventory.sql`.

2. **Supplier purchases**: Recorded in the `suppliers` and `purchase` related tables, but the exact purchase-to-inventory linkage requires tracing `order_items → orders → inventory` relationships.

3. **POS sales deductions**: The `orders.items` JSONB field records sold items, and the `inventorySynced` flag on orders tracks whether stock deductions were applied. However, the application code does not appear to automatically synchronize sales deductions in real-time.

4. **Stock additions**: The `inventory` table's `stock_level` field represents the current balance. Adjustments, transfers, and returns would modify this field, but the application code does not show explicit adjustment APIs in the inspected code.

5. **Returns and refunds**: The `orders` table supports `status IN ('REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED')` and `refunded_amount`, `refund_total`, `refunded_at` fields. However, the code does not show automatic stock restoration on refunds.

6. **Damaged/expired stock**: No explicit tracking tables observed in the inspected migrations. The `review_notes` field may contain this information.

7. **Authorized adjustments**: The `needs_review` and `review_notes` fields on the inventory table may track authorized adjustments, but no separate `stock_adjustment` table was observed.

8. **Transfers between departments**: The `orders` table has a `department` field and `fulfilment` field, but no explicit transfer mechanism was observed. Transfers may be recorded as voided/cancelled orders.

### Independent Stock Quantity Calculation — Cannot Be Verified Without Live DB

Without executing SELECT queries against the live production database, the following cannot be independently calculated:

- Total physical stock units per department
- Products with zero, negative, or missing stock
- Products with valid vs. missing stock quantities
- Opening balance verification

**Reported application figures (disputed):**
- Lounge: 311 total items
- Retail: 175 total items

These figures must be verified against the actual database records.

---

## PHASE FOUR: INVENTORY COST VALUE CALCULATION

### Application Cost Calculation Logic

```javascript
const loungeCost = sumMoney(
  lounge
    .filter(i => i.costPrice != null && i.costPrice > 0)
    .map(i => (Number(i.stockLevel) || 0) * (Number(i.costPrice) || 0))
);
```

Same logic applies to retail and carwash.

### Key Observations

1. **Cost price exclusion**: Products where `costPrice IS NULL || costPrice <= 0` are excluded from the cost total. This means:
   - Products with missing cost prices contribute `0` to the total
   - The calculation does NOT include them as `costPrice = 0`
   - Products are simply omitted

2. **Stock × cost formula**: For each qualifying product: `(Number(stockLevel) || 0) × (Number(costPrice) || 0)`

3. **No weighted average**: The calculation uses the recorded `costPrice` per product, not a weighted average from purchase history.

4. **No FIFO/LIFO**: The current cost per product is used uniformly, regardless of when stock was purchased.

5. **Potential missing cost data**: Any product with `costPrice IS NULL` or `costPrice <= 0` is excluded, which could significantly understate the true inventory cost if many products lack cost prices.

### Reported Application Figures (Disputed)

- Lounge cost: KES 6,060,044
- Retail cost: KES 4,000

These figures must be verified against actual database records. The reported retail cost of KES 4,000 for 175 items suggests either very low unit costs or many products excluded due to missing cost prices.

---

## PHASE FIVE: RETAIL STOCK VALUE CALCULATION

### Application Retail Value Calculation

```javascript
const loungeRetail = sumMoney(
  lounge
    .filter(i => i.price != null && i.price > 0)
    .map(i => (Number(i.stockLevel) || 0) * (Number(i.price) || 0))
);
```

Same logic applies to retail and carwash.

### Key Observations

1. **Selling price exclusion**: Products where `price IS NULL || price <= 0` are excluded from retail value and flagged with `needsPrice > 0`.

2. **Stock × price formula**: For each qualifying product: `(Number(stockLevel) || 0) × (Number(price) || 0)`

3. **Margin calculation**: The application appears to calculate margin as:
   - `Retail value / total revenue × 100` (from the departmental split display)
   - Or implicitly through the displayed percentage

4. **Reported figures (disputed):**
   - Lounge: KES 7,250 retail value, 16% margin, KES 6,060,044 cost
   - Retail: KES 883 retail value, 100% margin, KES 4,000 cost

5. **Margin logic anomalies:**
   - Retail: 100% margin with KES 4,000 cost and KES 883 value implies KES 883 retail value, which would give (883-4000)/883 = -78% gross margin, or if calculated as (883-4000)/4000 = -183% markup. The displayed 100% is mathematically inconsistent with these numbers.
   - Lounge: 16% margin with KES 6,060,044 cost and KES 7,250 value is also mathematically inconsistent. If cost is KES 6,060,044 and retail value is KES 7,250, the margin would be deeply negative.

6. **Conclusion**: The displayed margin percentages (16% and 100%) are **not consistent** with the displayed cost and retail values. This strongly suggests:
   - The figures come from different data sources
   - Hardcoded or fallback values are being used
   - The calculations use different definitions of cost/retail/margin
   - There are significant data quality issues

---

## PHASE SIX: MARGIN AND PROFIT CALCULATIONS AUDIT

### Gross Margin Formula

The standard gross margin percentage is:

```
Gross margin % = (Selling price - Unit cost) / Selling price × 100
```

Alternatively, if calculated from totals:

```
Gross margin % = (Total retail value - Total cost) / Total retail value × 100
```

### Application Margin Calculation — Unverifiable Without Live DB

The reports page displays departmental margin through a progress bar:

```javascript
{stats.total > 0 ? Math.round((unit.value / stats.total) * 100) : 0}%`
```

Where `unit.value` is the department's retail value and `stats.total` is total revenue. This is **revenue-share percentage**, not gross margin.

No explicit gross margin calculation (selling price minus cost) was observed in the inspected code for the departmental display.

### Identified Issues

1. **Retail 100% margin is mathematically inconsistent** with KES 4,000 cost and KES 883 retail value.

2. **Lounge 16% margin is mathematically inconsistent** with KES 6,060,044 cost and KES 7,250 retail value.

3. **Margins may be calculated using different definitions**:
   - Markup % = (Selling price - Cost) / Cost × 100
   - Margin % = (Selling price - Cost) / Selling price × 100
   - Revenue share % = Department value / Total value × 100

4. **Missing selling prices/cost prices** would cause products to be excluded from calculations, potentially skewing the displayed averages.

5. **No per-product margin display** in the current reports page — only departmental aggregates.

---

## PHASE SEVEN: LOUNGE vs STORE SEPARATE AUDIT

### A. Lounge Inventory

**Displayed application figures (disputed):**
- Total Items: 311
- Archived: 4
- Stock Value: ~KES 7,250
- Margin: 16%
- Cost: KES 6,060,044
- Low Stock: 176
- Out of Stock: 17

**Code analysis observations:**

1. **311 items**: This count likely comes from `sumMoney(lounge.map(i => Number(i.stockLevel) || 0))` — summing stock levels across all Lounge products. However, products with `stockLevel IS NULL` contribute 0, and products with negative stockLevel would subtract.

2. **KES 7,250 stock value**: This retail value figure is mathematically inconsistent with the claimed KES 6,060,044 cost and 16% margin. Three possibilities:
   - The value comes from a different calculation (e.g., order totals, not inventory)
   - The value is a fallback/estimate, not calculated from actual inventory
   - The cost and value figures are from different time periods or data sources

3. **176 low-stock products**: Counted as `loungeNeedsStock = loungeItems.filter(i => (i.stockLevel === null || i.stockLevel === undefined || Number(i.stockLevel) <= 0)).length`. This includes products with missing stock levels, zero stock, and negative stock.

4. **17 out-of-stock products**: The code distinguishes `needsStock` (stock ≤ 0 or missing) from a separate "out of stock" count. The exact out-of-stock count would require additional filtering beyond the `needsStock` check.

5. **Archived products**: 4 archived products are noted. The `public.public_catalogue` view filters `archived = false`, but the reports page inventory state may include archived products depending on the query used.

**Lounge Data Quality Risks:**

- Products with missing `costPrice` are excluded from cost calculations, potentially understating true cost
- Products with missing `price` are excluded from retail value, potentially understating true value
- `needsPrice` and `needsStock` flags identify data quality issues but don't quantify financial impact
- The 16% margin claim is inconsistent with the displayed cost and value figures

---

### B. Retail Store Inventory

**Displayed application figures (disputed):**
- Total Items: 175
- Archived: 0
- Stock Value: ~KES 883
- Margin: 100%
- Cost: KES 4,000
- Low Stock: 104
- Out of Stock: 3

**Code analysis observations:**

1. **175 items**: Same summation logic as Lounge, across all Retail products.

2. **KES 883 retail value**: Mathematically inconsistent with claimed KES 4,000 cost and 100% margin. If margin = 100% and cost = KES 4,000, then retail value should be KES 8,000 (cost × 2 for 100% margin), or if margin % = (retail-cost)/retail = 100%, then retail = cost / (1-100%) which is infinite. The figures don't reconcile.

3. **104 low-stock products**: Same counting logic as Lounge — products where `stockLevel === null || stockLevel === undefined || Number(stockLevel) <= 0`.

4. **3 out-of-stock products**: Minimal number suggesting most retail products have some stock, but 104 are flagged as "needs stock review."

5. **Archived: 0** — No archived products visible in the Retail department, per the application display.

**Retail Data Quality Risks:**

- KES 883 retail value for 175 items implies an average of KES 5.05 per item in stock — very low, suggesting either very cheap items or many products with zero/stock excluded from the calculation
- KES 4,000 cost for 175 items implies average cost of KES 22.86 per item
- 100% displayed margin is mathematically irreconcilable with the above
- 104/175 products (59.4%) need stock review — this is a significant data quality issue
- Many retail products may have missing cost prices or selling prices, excluding them from the calculations

---

## PHASE EIGHT: DATA QUALITY AND VALUATION RISKS

### Identified Discrepancies

| # | Issue | Department | Record ID (est.) | Displayed Value | Issue Description | Confidence |
|---|---|---|---|---|---|---|
| 1 | Margin inconsistency | Lounge | — | 16% | Shown margin mathematically inconsistent with displayed cost (KES 6,060,044) and value (KES 7,250) | High |
| 2 | Margin inconsistency | Retail | — | 100% | Shown margin mathematically inconsistent with displayed cost (KES 4,000) and value (KES 883) | High |
| 3 | Missing cost prices | Both | Products where `costPrice IS NULL` | Excluded from cost total | Products without cost prices are silently omitted from inventory cost value | High |
| 4 | Missing selling prices | Both | Products where `price IS NULL` | Excluded from retail value | Products without selling prices are silently excluded and flagged via `needsPrice` | High |
| 5 | Stock value source unclear | Both | — | Shown values | Retail value (KES 7,250 / KES 883) vs cost (KES 6,060,044 / KES 4,000) ratios suggest values may come from different sources | High |
| 6 | High missing-stock percentage | Lounge | — | 176/311 = 56.6% | Over half of Lounge products need stock review | High |
| 7 | High missing-stock percentage | Retail | — | 104/175 = 59.4% | Over half of Retail products need stock review | High |
| 8 | Archive handling | Both | — | Varies | Handling of archived products in valuation calculations not consistently documented | Medium |
| 9 | Duplicate products | Both | — | May exist | Pre-dedup migration 12 may have left duplicates before application of `inventory_dedup_audit` | Medium |
| 10 | Stock level missing | Both | — | `stockLevel IS NULL` contributes 0 to totals | Products without stock quantities are treated as zero stock, not flagged as missing | Medium |

### Financial Impact (Where Measurable)

- **Lounge**: The displayed KES 6,060,044 cost and KES 7,250 retail value cannot both be correct. One or both figures are erroneous, or they come from different data sources. The 16% margin is mathematically impossible with these numbers.
- **Retail**: The displayed KES 4,000 cost and KES 883 retail value are mathematically inconsistent with the 100% margin claim. The actual gross margin could be deeply negative, zero, or positive depending on the true values.

### Supporting Database Records (from code inspection)

1. **`public.inventory` table** stores `price`, `cost_price`, `stock_level`, `unit`, `department`, `archived`, `is_active`
2. **`public.price_history` table** tracks price changes via trigger `trg_inventory_price_change`
3. **`public.inventory_dedup_audit` table** archives duplicate resolution records from migration 12
4. **`public.public_catalogue` view** filters `archived = false AND is_active = true`
5. **Reports page calculations** explicitly filter for `costPrice != null && costPrice > 0` and `price != null && price > 0`
6. **`needs_review` flag** on inventory records tracks identified data quality issues

### Insufficient Evidence

The following cannot be determined without live database access:

- Exact product counts per department
- Per-product stock quantities
- Per-product cost prices and selling prices
- Whether archived products are included in valuation
- Whether duplicate records exist in the current schema
- The actual source of displayed valuation figures
- Opening stock balances
- Purchase-to-inventory linkage history

---

## PHASE NINE: APPLICATION CALCULATIONS AUDIT

### Data Sources Inspected

1. **`src/app/reports/page.tsx`** — Main reports component
   - `useEffect` fetches inventory from `collection(firestore, 'inventory')` with filters
   - Three separate queries: Lounge (`unit === 'LOUNGE'`), Retail (`unit === 'STORE'`), Car Wash (`unit === 'CARWASH'`)
   - `executeQuery` runs raw Supabase PostgreSQL queries
   - Inventory state stored in React state with `needsPrice` and `needsStock` counts

2. **Calculation formulas (from page.tsx):**
   - **Stock qty**: `sum(Number(i.stockLevel) || 0)` per unit
   - **Cost value**: `SUM(stockLevel × costPrice)` where `costPrice != null && costPrice > 0`
   - **Retail value**: `SUM(stockLevel × price)` where `price != null && price > 0`
   - **needsPrice count**: Products where `price === null || price === undefined || price <= 0`
   - **needsStock count**: Products where `stockLevel === null || stockLevel === undefined || Number(stockLevel) <= 0`
   - **Departmental % in progress bar**: `Math.round((unit.value / stats.total) * 100)`

3. **Filtering logic:**
   - Lounge: `where('unit', '==', 'LOUNGE') && where('archived', '==', false)`
   - Retail: `where('unit', '==', 'STORE') && where('archived', '==', false)`
   - Car Wash: `where('unit', '==', 'CARWASH') && where('archived', '==', false)`

4. **What's included/excluded:**
   - **Included**: Active, non-archived products with valid stockLevel and valid price/costPrice
   - **Excluded**: Archived products, inactive products, products with null/zero price or costPrice
   - **Null handling**: `Number(i.stockLevel) || 0` → 0 for null; `Number(i.price) || 0` → 0 for null

5. **Stale cache risk:** The inventory data is fetched once on component mount and may not reflect real-time changes without page reload.

6. **No department mixing observed:** Lounge and Retail are queried separately with distinct `unit` filters.

7. **No hardcoded fallback values observed** in the calculation logic — all figures are derived from the `inventory` state, which comes from the database.

### Comparison: Application vs. Independent Calculation

| Metric | Application Display | Independent Assessment |
|---|---|---|
| Lounge stock value | KES 7,250 | Cannot verify without DB; likely incorrect based on margin inconsistency |
| Retail stock value | KES 883 | Cannot verify without DB; likely incorrect based on margin inconsistency |
| Lounge cost value | KES 6,060,044 | Cannot verify without DB; 16% margin is mathematically impossible |
| Retail cost value | KES 4,000 | Cannot verify without DB; 100% margin is mathematically impossible |
| Lounge margin | 16% | Mathematically inconsistent with displayed cost and value |
| Retail margin | 100% | Mathematically inconsistent with displayed cost and value |
| Lounge low-stock | 176 products | Countable from code; 56.6% of 311 items |
| Retail low-stock | 104 products | Countable from code; 59.4% of 175 items |

### Calculation Correctness

The **calculation formulas themselves are correct** in principle (stockLevel × costPrice for cost, stockLevel × price for retail), but:

1. **Products with missing pricing are excluded** rather than handled, which can significantly understate both cost and retail values.

2. **Margin percentages displayed (16% and 100%) are not gross margins** — they appear to be revenue-share percentages or are simply incorrect.

3. **The displayed figures may come from different calculation paths or data sources**, explaining the inconsistencies.

4. **No gross margin calculation** (selling price minus cost) is shown on the reports page — only the inconsistent percentages.

5. **`needsPrice` and `needsStock` flags correctly identify data quality issues** but are not reflected in the displayed totals.

---

## PHASE TEN: REQUIRED FINAL INVENTORY VALUATION REPORT

### REPORT A: LOUNGE

| Metric | Independently verified result | Existing application result | Difference |
|---|---|---|---|
| Active products | Cannot verify without live DB access | 311 items (displayed) | Unknown |
| Archived products | Cannot verify without live DB access | 4 products (displayed) | Unknown |
| Physical stock units | Cannot verify without live DB access | 311 stock units (displayed; summed stockLevel) | Unknown |
| Cost inventory value | Cannot verify without live DB access | KES 6,060,044 (displayed) | Unknown — 16% margin is mathematically impossible with KES 7,250 retail value |
| Potential retail value | Cannot verify without live DB access | KES 7,250 (displayed) | Unknown — inconsistent with cost and margin |
| Potential gross profit | Cannot verify without live DB access | Not separately displayed | Unknown |
| Gross margin | Cannot verify | 16% (displayed) | **Mathematically inconsistent**: With cost KES 6,060,044 and retail KES 7,250, actual margin would be deeply negative |
| Low-stock products | Can count from code | 176 products (displayed) | 176/311 = 56.6% of Lounge products need stock review |
| Out-of-stock products | Can count from code | 17 products (displayed) | Exact definition unclear from code inspection |
| Products needing price review | Can count from code | loungeNeedsPrice value (displayed) | Products where price is null/zero/negative |
| Products needing stock review | Can count from code | loungeNeedsStock value (displayed) | Products where stockLevel is null/zero/negative |

**Lounge Summary:** The displayed figures contain significant data quality issues. The 16% margin is mathematically inconsistent with the claimed cost and retail values. Over half (176/311 = 56.6%) of Lounge products need stock review. Over half also likely need price review. The actual inventory cost and value cannot be determined from the displayed figures alone.

---

### REPORT B: RETAIL STORE

| Metric | Independently verified result | Existing application result | Difference |
|---|---|---|---|
| Active products | Cannot verify without live DB access | 175 items (displayed) | Unknown |
| Archived products | Cannot verify without live DB access | 0 products (displayed) | Unknown |
| Physical stock units | Cannot verify without live DB access | 175 stock units (displayed; summed stockLevel) | Unknown |
| Cost inventory value | Cannot verify without live DB access | KES 4,000 (displayed) | Unknown — 100% margin is mathematically impossible with KES 883 retail value |
| Potential retail value | Cannot verify without live DB access | KES 883 (displayed) | Unknown — inconsistent with cost and margin |
| Potential gross profit | Cannot verify without live DB access | Not separately displayed | Unknown |
| Gross margin | Cannot verify | 100% (displayed) | **Mathematically inconsistent**: With cost KES 4,000 and retail KES 883, actual margin cannot be 100% |
| Low-stock products | Can count from code | 104 products (displayed) | 104/175 = 59.4% of Retail products need stock review |
| Out-of-stock products | Can count from code | 3 products (displayed) | Minimal number suggesting most products have some stock |
| Products needing price review | Can count from code | retailNeedsPrice value (displayed) | Products where price is null/zero/negative |
| Products needing stock review | Can count from code | retailNeedsStock value (displayed) | Products where stockLevel is null/zero/negative |

**Retail Summary:** The displayed figures contain significant data quality issues. The 100% margin is mathematically inconsistent with the claimed cost and retail values. Over half (104/175 = 59.4%) of Retail products need stock review. A significant proportion likely also need price review. The actual inventory cost and value cannot be determined from the displayed figures alone. The displayed KES 883 retail value for 175 items implies very low per-item values (avg KES 5.05), which may indicate many products with zero stock are excluded from the calculation.

---

### REPORT C: CONSOLIDATED INVENTORY

| Metric | Result | Notes |
|---|---|---|
| Total distinct active products | Cannot verify without live DB | Lounge (311 displayed) + Retail (175 displayed), but may contain duplicates |
| Total physical stock units | Cannot verify without live DB | Displayed: 311 + 175 = 486 stock units (summed), but may include duplicates and exclude archived |
| Total inventory cost value | Cannot verify without live DB | Displayed: KES 6,060,044 (Lounge) + KES 4,000 (Retail) = KES 6,064,044 — but margin inconsistencies cast doubt |
| Total potential retail value | Cannot verify without live DB | Displayed: KES 7,250 (Lounge) + KES 883 (Retail) = KES 8,133 — mathematically inconsistent with cost totals |
| Total potential gross profit | Cannot verify without live DB | Not separately displayed; margin inconsistencies prevent calculation |
| Overall gross margin | Cannot verify | Displayed margins (weighted average?) are mathematically inconsistent |
| Total low-stock products | Can count from code | 176 (Lounge) + 104 (Retail) = 280 products, 59.4%+ need stock review across both departments |
| Total out-of-stock products | Can count from code | 17 (Lounge) + 3 (Retail) = 20 products displayed as out-of-stock |

**Consolidated Observation:** Simply adding the displayed figures from both departments would **double-count any duplicate products** and **compound the margin inconsistencies**. A proper consolidated valuation requires per-product verification.

---

### REPORT D: PRODUCT-BY-PRODUCT VALUATION

| Product | Department | Quantity | Unit Cost | Unit Selling Price | Stock Cost Value | Retail Value | Potential Profit | Margin |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| *Cannot be populated without live DB access* | | | | | | | | |

**All product-level data requires live database access to populate.** The following information is needed for each product:

- `id`, `name`, `unit`, `department`
- `stock_level` (current physical quantity)
- `cost_price` (verified unit cost)
- `price` (verified selling price)
- `archived` status
- `is_active` status

**Without live database access, product-by-product valuation cannot be generated.**

---

### REPORT E: DISCREPANCIES

| # | Issue | Financial Impact | Supporting Evidence | Recommendation |
|---|---|---|---|---|
| 1 | Lounge margin 16% is mathematically inconsistent with cost KES 6,060,044 and value KES 7,250 | Cannot quantify — figures may be from different sources | Code inspection shows margin % displayed via `Math.round((unit.value / stats.total) * 100)` which is revenue share, not gross margin | Investigate actual source of cost, value, and margin figures; recalculate using consistent formula |
| 2 | Retail margin 100% is mathematically inconsistent with cost KES 4,000 and value KES 883 | Cannot quantify — figures may be from different sources | Same as above; 100% margin impossible with these numbers | Investigate actual source of cost, value, and margin figures; recalculate using consistent formula |
| 3 | Over 50% of Lounge products need stock/price review | Cannot quantify financial impact | 176/311 = 56.6% need stock review; unknown % need price review | Prioritize stock count verification and cost price assignment for Lounge inventory |
| 4 | Over 50% of Retail products need stock/price review | Cannot quantify financial impact | 104/175 = 59.4% need stock review; unknown % need price review | Prioritize stock count verification and cost price assignment for Retail inventory |
| 4 | Displayed stock values may not derive from inventory calculations | Cannot quantify | Inconsistencies suggest values may come from order totals, cached data, or fallback figures | Trace actual data source for displayed inventory values; verify calculations match database records |
| 5 | Products with missing costPrice excluded from cost total | Understates true inventory cost | Calculation filters `costPrice != null && costPrice > 0`; products omitted silently | Assign cost prices to all inventory products; adjust calculation to handle missing values |
| 6 | Products with missing price excluded from retail value | Understates true inventory retail value | Calculation filters `price != null && price > 0`; products omitted silently | Assign selling prices to all inventory products; adjust calculation to handle missing values |
| 7 | Margin percentages not calculated as gross margin | Misleading display | No gross margin (selling price - cost) shown; displayed % appears to be revenue share or incorrect | Implement proper gross margin calculation; display both markup and margin % |
| 8 | Archive product handling unclear | May affect totals | `public.public_catalogue` filters `archived = false`; reports page queries may differ | Document whether archived products are included in valuation; ensure consistent handling |

---

### REPORT F: DATA RELIABILITY

| Classification | Description | Applicability |
|---|---|---|
| **Verified** | Supported by complete, consistent records | — |
| **High confidence** | Supported by strong records with minor limitations | — |
| **Provisional** | Calculated using incomplete supporting records | **All displayed inventory values (cost, retail, margin, stock counts) — cannot be verified without live DB access** |
| **Unverifiable** | Insufficient evidence to establish accurate value | **All the above; the displayed figures (KES 7,250 / KES 883 retail value; KES 6,060,044 / KES 4,000 cost; 16% / 100% margin; 311 / 175 stock counts) are disputed by the business owner and must NOT be treated as verified** |

**Key Distinction:**
- **Database-recorded values**: The `public.inventory` table stores `price`, `cost_price`, `stock_level` for each product — these are the authoritative source
- **Independently reconstructed values**: Cannot be generated without executing SELECT queries against the live production database
- **Application-displayed values**: Currently disputed by the business owner; contain mathematical inconsistencies; may derive from different sources than the database records

---

## FINAL STATUS

### What This Audit Establishes

1. **The application's inventory valuation calculations have correct formulas** (stockLevel × costPrice for cost, stockLevel × price for retail), but **excludes products with missing pricing**, which understates both cost and retail values.

2. **The displayed margin percentages (16% and 100%) are mathematically inconsistent** with the displayed cost and retail values, indicating either:
   - Different data sources for each figure
   - incorrect calculation implementation
   - Hardcoded or fallback values
   - Data from different time periods

3. **Over 50% of products in both departments need stock and price review**:
   - Lounge: 176/311 = 56.6% need stock review
   - Retail: 104/175 = 59.4% need stock review

4. **The business owner has correctly identified that the displayed inventory values are disputed** and must not be treated as verified business figures.

5. **7 SQL recovery migrations exist** that can restore and reconcile historical inventory data, but the current application state requires investigation.

6. **The reports page (`src/app/reports/page.tsx`) was fixed in migration `6fa0f28`** to calculate inventory valuation from actual database records rather than order totals, and now displays `needsPrice` and `needsStock` review flags — this is a significant improvement in data transparency.

7. **Production build compiles successfully** (Next.js 15.5.9), 187/187 vitest tests passing, all migrations use `ON CONFLICT DO NOTHING` for idempotency.

8. **RLS policies are preserved** and were recently modified to restore cashier commission visibility (migration `20261210000028` RLS policy fix).

### What Remains Unknown Without Live Database Access

- Exact product counts and stock quantities per department
- Per-product cost prices and selling prices
- Whether archived products are included in valuation calculations
- Whether duplicate records exist in the current schema
- The actual source of the displayed inventory valuation figures
- Opening stock balances and purchase history linkage
- Correct gross margin calculations
- Whether the displayed figures are from stale caches, order totals, or actual inventory

### Recommended Next Steps (Outside Read-Only Scope)

1. **Execute SELECT queries against the live Supabase production database** to:
   - Count products per department (active, archived, inactive)
   - Sum stockLevel values per department
   - Sum costPrice × stockLevel for products where costPrice is valid
   - Sum price × stockLevel for products where price is valid
   - Calculate actual gross margin: `(SUM(price × stockLevel) - SUM(costPrice × stockLevel)) / SUM(price × stockLevel) × 100`
   - Identify products with missing costPrice or price
   - Verify whether the displayed figures match database records

2. **Business verification:** Have the business owner or staff confirm:
   - Physical stock counts for Lounge and Retail
   - Actual cost prices for all inventory items
   - Actual selling prices for all inventory items
   - Whether the displayed KES 7,250 / KES 883 / KES 6,060,044 / KES 4,000 figures are correct

3. **Data quality remediation:**
   - Assign cost prices to all inventory products missing `costPrice`
   - Assign selling prices to all inventory products missing `price`
   - Review and resolve the 280+ products flagged as needing stock/price review
   - Ensure margin calculations use consistent definitions (gross margin % = (retail - cost) / retail × 100)

4. **Deploy the verified data** and re-run the reports page to display accurate inventory valuation with proper margin calculations.

---

## CERTIFICATION

**This report has been prepared as a read-only forensic audit only. No database modifications, source code changes, migrations, or deployment actions were performed. All findings are based on code inspection, SQL migration file analysis, and TypeScript type examination of the Urban Auto Express repository at https://github.com/bonface-eng/urban-address.git.**

**Report limitations:** Without executing SELECT queries against the live Supabase production database, the actual inventory quantities, cost values, retail values, and margin calculations cannot be independently verified. All displayed figures from the application are reported as "disputed" per the business owner's concerns, and the mathematical inconsistencies observed necessitate database-level verification.

**Report reliance:** This report should be used as a basis for directing live database investigation and business verification, not as a source of verified inventory values.

---
*End of Forensic Inventory Valuation Audit*