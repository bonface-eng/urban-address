# Store inventory recovery reconciliation

Reference: the 8-page Store stocktake dated 2026-12-06. The PDF's product table and the committed import snapshot were checked page by page; all 158 source IDs match, and every row's Unit is `STORE`. Stock value and stock status rows on pages 5-8 were aligned by row order to the product rows on pages 1-4. The full row-level reconciliation is in [STORE_INVENTORY_RECONCILIATION_2026-12-06.csv](STORE_INVENTORY_RECONCILIATION_2026-12-06.csv).

## Findings before recovery

- The source import migration maps all 158 source IDs to inventory records. The subsequent classification migration also contains all 158 IDs and updates their department metadata; it does not delete or recreate products.
- That classification leaves 39 source rows in Store, moves 115 to Auto Accessories, and sets 4 to review-only. This accounts for the Store POS omissions: 119 stocktake products were moved out of the Store department or excluded from its POS query.
- The prior migration's exact product-level department, category, and subcategory appear in the CSV. The 119 affected rows are identified by source ID there. No source row is missing from the import/classification mapping, so recovery requires no inserts.
- The document contains 158 unique source IDs and 152 distinct normalized product names. Repeated names occur across distinct source IDs; they are preserved as separate records. No duplicate product rows are created or merged.
- The prior migration's curated categories remain attached to their existing product records. The Store POS and Store inventory category pickers did not include the Auto-category labels assigned to these rows, so those category choices are added to the Store filters. The department is restored without rewriting category, subcategory, identifiers, price, cost, barcode, image, stock, or transaction data.
- The source contains 65 blank categories and 24 barcodes displayed in scientific notation. These issues are flagged in the CSV and left unchanged; no category or barcode values are invented.
- The live database currently has 73 of these 158 rows marked `needs_review`. The four department-only exclusions are now resolved by the stocktake's Unit field; existing review flags are retained so incomplete categories, barcode source values, and other catalog review notes remain visible.
- The existing image audit maps 147 supplied image files to catalog products. Six product names still lack a safe image match: `airfreshner`, `flamingo tire shine 5l`, `minute maid 400ml`, `Oto Degreaser`, `sameili airfreshener`, and `urban 26`. No image is reassigned in this recovery. Existing image mapping and fallback behavior remain in place.
- One legacy `Black & White 750ml` row is outside this stocktake and remains unchanged.

## Recovery plan and implementation

1. Reclassify the 115 rows currently marked `AUTO_ACCESSORIES` and the 4 review-only rows to `STORE`, using the authoritative source IDs from the stocktake.
2. Keep each row's existing database primary key and all non-department inventory and transaction fields. Remove only the obsolete department-ambiguity phrases from review notes; existing review flags are retained.
3. Leave the 39 source rows already assigned to `STORE` unchanged, along with products outside the stocktake.
4. Add the existing automotive category labels to the Store POS and inventory category choices so restored products remain searchable and selectable by their established category.
5. Insert no records and create no inventory movements. The migration installs a `SECURITY DEFINER` RPC restricted to authenticated administrators. After the migration is applied, the Inventory page offers a confirmation button to an authorized admin while affected stocktake rows remain outside Store. The RPC checks that all 119 affected source IDs resolve to exactly one `unit='STORE'` inventory row before updating; it aborts without changing data if that precondition fails. Rerunning it is safe.

## Counts and verification limits

- Authoritative stocktake: 158 rows, 158 unique source IDs.
- Source rows already assigned to Store by the prior migration: 39.
- Rows to restore to Store: 119 (115 from Auto Accessories and 4 from review-only).
- Rows to insert / duplicate records prevented: 0 / 0.
- Product category or image references changed by the recovery migration: 0 / 0.
- Product images with safe matches / products still lacking a safe match: 152 rows / 6 product names. The existing static integration contains 147 distinct supplied source files; repeated inventory rows can share one product image.
- Prices, costs, barcode values, stock levels, min-stock alerts, stock movements, and historical transactions changed: 0.
- Live database read-only verification found all 158 rows exactly once, with 39 in Store, 115 in Auto Accessories, and 4 review-only. No rows were archived or inactive. Product names, sale prices, costs, and barcodes match the stocktake. Two current stock values differ from the historical stocktake: `aero bathroom airfreshener` is 10 versus 11, and `afia 500ml` is 60 versus 62. Both current values are preserved.
- The database's department-protection trigger rejected a direct database-role update; that transaction rolled back and changed no rows. No trigger bypass is included. The live department counts above remain pre-recovery until an authenticated administrator invokes the protected RPC after its migration is applied.
- The protected RPC has since been installed transactionally in the live database. Its privilege check confirms that it is `SECURITY DEFINER`, denied to `anon`, and executable by `authenticated`; installing it changed no inventory rows. The inventory update still requires the signed-in administrator confirmation in the app.

The prior classification audit's department conclusions are superseded for these 158 stocktake rows by the explicit `STORE` unit in the authoritative PDF. Products outside this stocktake are not reclassified.
