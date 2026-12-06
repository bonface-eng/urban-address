# Inventory Import Reconciliation — 2026-12-06

## Source files

All pages were extracted: Lounge 14, Store 8, and Car Wash 4.

## Database reconciliation

| Business Unit | Source Records | Imported | Updated | Skipped | Discrepancies |
|---|---:|---:|---:|---:|---:|
| LOUNGE | 291 | 19 | 272 | 0 | 0 |
| STORE | 158 | 24 | 134 | 0 | 0 |
| CARWASH | 76 | 73 | 3 | 0 | 0 |

The database confirms 525 unique source rows and 0 field mismatches. 116 rows were created, 409 existing records were updated, and no source rows were skipped. A second import was tested inside a rolled-back transaction; it created no duplicates and preserved later product price/stock edits and service price edits.

| Business Unit | Record Type | Outcome | Rows | Mismatches |
|---|---|---|---:|---:|
| CARWASH | SERVICE | created | 73 | 0 |
| CARWASH | SERVICE | updated | 3 | 0 |
| LOUNGE | PRODUCT | created | 19 | 0 |
| LOUNGE | PRODUCT | updated | 272 | 0 |
| STORE | PRODUCT | created | 24 | 0 |
| STORE | PRODUCT | updated | 134 | 0 |

## Source-data review flags

| Business Unit | Missing Categories | Blank Barcodes | Scientific Notation Barcodes | Duplicate Name Groups | Negative Stock Rows |
|---|---:|---:|---:|---:|---:|
| LOUNGE | 2 | 139 | 150 | 2 | 14 |
| STORE | 65 | 134 | 24 | 5 | 0 |
| CARWASH | 0 | 76 | 0 | 7 | 0 |

- Scientific-notation barcodes are stored as text exactly as displayed in the PDFs and marked for review; their original digits cannot be confirmed from the supplied representation.
- Blank categories and barcodes remain blank. No replacement values were invented.
- Repeated names with separate source IDs remain separate records. No source row was removed because of a duplicate-looking name.
- Negative Lounge stock values and zero and non-zero cost prices are preserved. Car Wash services retain the source category, sale price, cost, minimum alert value, source ID, and the literal `UNLIMITED` stock designation.
- The PDFs do not provide a status field. Imported rows are enabled in the existing catalogs; this is an application default, not a status extracted from the source.
- Physical products use the inventory catalog. Car Wash entries use `carwash_services`, have `track_stock = false`, and are sold without physical-stock deductions.

## Audit trail

The reconciliation table records the original and imported stock values for products and the source values for services. First import outcomes are 116 created and 409 updated; reruns leave those outcomes and product stock unchanged. Duplicate source-reference counts (inventory/services): 0/0.
