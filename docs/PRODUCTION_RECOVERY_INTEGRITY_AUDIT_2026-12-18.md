# Production recovery and integrity cross-check — 18 December 2026

## Scope and safety

Compared the current GitHub `main` code and source inventory import file with the connected Supabase production database. This is not a full backup. No historical transaction was fabricated, deleted, or re-created. Product IDs, prices, stock balances, order rows, payment references, and staff identities were preserved unless an explicit safe repair is documented below.

## Inventory source coverage

The repository source manifest contains 525 import records:
- Lounge: 291
- Store: 158
- Car Wash services: 76

The live `inventory_import_reconciliation` table contains 525 records. After the reconciliation repair, all 525 source records resolve to an existing target row. No duplicate active inventory group exists under the database's unit + normalized name + size uniqueness rule.

Two historical Lounge source rows had target IDs that no longer existed:
- Richot 750ml source row (KES 1,800 / source stock 1) was mapped to the existing active canonical Richot product (KES 2,000 / stock 2).
- Sausage source row (KES 50 / source stock 263) was mapped to the existing active canonical Sausage product (KES 50 / stock 60).

The canonical products already had other source references. Both existing products were retained; no second product was inserted. Their current prices and stock balances were not overwritten. Both mappings are flagged for review because source values differ.

The two mappings were repaired directly in production using a transaction with precondition checks. This migration records the same repair idempotently for repository history; it is a no-op when the production mapping is already correct.

Four missing Lounge products were previously restored from exact recovery snapshots using their original IDs. Two additional Naka Lounge products (Balozi Lager Can 500ml and Bond 7 250ml) were restored from exact snapshot records. The Steam Wash catalogue restoration was merged in PR #33.

## Orders and sales evidence

- 273 orders are represented in `recovery_snapshot_orders`; all 273 have a matching live order ID.
- 188 live orders are newer than that snapshot and therefore are not expected to appear in it.
- The live order table contains historical records beyond the inventory snapshot. Do not replace it with the snapshot.
- The commission ledger contains 225 posted entries totalling KES 25,290.

The available snapshot does not prove completeness for every finance, terminal, supplier, or staff-related table. Empty tables are not evidence that records were deleted.

## Integrity findings requiring review

1. Six inventory rows have negative stock. The movement log shows legitimate stock decrements continuing below zero for at least Keringet 1 Litre; this is evidence of an oversell/stock-control issue, not a reliable basis for guessing the correct physical quantity.
2. One Car Wash catalogue inventory row, `normal wash`, has stock 999,998. It appears to be a service catalogue row, but its stock-tracking configuration and checkout use must be verified before altering it.
3. Four historical orders use cashier IDs that do not resolve against current profile UIDs. Their cashier names remain in the order rows. No current employee has been substituted.
4. 225 imported inventory records remain flagged for manual review. Notes include source-PDF barcode values that cannot be recovered exactly, missing source categories, and historical duplicate/price conflicts.
5. The Supabase migration history does not line up one-to-one with the repository migration files. Some schema changes were applied manually/through alternate workflows. Do not blindly replay the entire migration directory against production.
6. Supabase advisors report security/performance findings, including leaked-password protection disabled and RLS initialization-plan warnings. Do not alter RLS policies en masse without policy-by-policy behavior tests.

## Code safety correction in this PR

The admin inventory delete endpoint previously treated failed reference-count queries as zero references. That could understate deletion impact and permit a destructive action when the database could not verify the related order, stock, commission, or price-history records.

This PR changes those failures to throw and fail closed. The delete route therefore returns an error before writing the audit log or deleting the inventory row if impact analysis is incomplete. A regression test covers the failure path.

## Not safe to auto-repair

- Physical stock balances where the current movement history shows overselling but no current physical count is available.
- Richot's current price vs historical import price.
- Historical cashier identities where no current auth/profile identity matches.
- Missing finance/terminal/supplier records without source records.
- Migration-history drift without a full schema diff and verified migration ledger.

These are retained as explicit review items rather than guessed corrections.
