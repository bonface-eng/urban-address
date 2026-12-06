"""Generate the idempotent SQL migration from extracted PDF source rows."""

from __future__ import annotations

import json
import sys
from pathlib import Path


def sql_literal(value: object) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: python scripts/generate-inventory-import-migration.py SOURCE.json OUTPUT.sql")
    source_path, output_path = map(Path, sys.argv[1:])
    payload = json.loads(source_path.read_text(encoding="utf-8"))
    expected_pages = {"LOUNGE": 14, "STORE": 8, "CARWASH": 4}
    if payload.get("source_date") != "2026-12-06" or payload.get("page_counts") != expected_pages:
        raise ValueError("Source date or PDF page count does not match the reviewed 2026-12-06 inventory PDFs")
    records = [row for unit in ("LOUNGE", "STORE", "CARWASH") for row in payload["records"][unit]]
    if len(records) != sum(len(payload["records"][unit]) for unit in ("LOUNGE", "STORE", "CARWASH")):
        raise ValueError("Source record count mismatch")
    if any(row["record_type"] != ("SERVICE" if row["unit"] == "CARWASH" else "PRODUCT") for row in records):
        raise ValueError("Business-unit classification mismatch")
    source_refs = [f"INVENTORY-PDF:{r['unit']}:{r['source_id']}" for r in records]
    if len(source_refs) != len(set(source_refs)):
        raise ValueError("Duplicate source identifier in source records")

    json_rows = []
    for row, source_ref in zip(records, source_refs):
        json_rows.append({
            "source_ref": source_ref,
            "source_id": row["source_id"],
            "name": row["name"],
            "category": row["category"],
            "unit": row["unit"],
            "barcode": row["barcode"] or None,
            "sale_price_kes": row["sale_price_kes"],
            "cost_price_kes": row["cost_price_kes"],
            "stock_level": row["stock_level"],
            "min_stock_alert": row["min_stock_alert"],
            "record_type": row["record_type"],
            "source_document": row["source_document"],
            "source_page": row["source_page"],
            "barcode_needs_review": row["barcode_needs_review"],
            "missing_category": row["missing_category"],
        })
    payload_sql = sql_literal(json.dumps(json_rows, ensure_ascii=False, separators=(",", ":")))

    sql = f'''-- Generated from the complete 2026-12-06 Lounge, Store, and Car Wash source PDFs.
-- Safe to rerun: source_ref is stable and stock is applied only on a source_ref's first import.

ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS source_external_id text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS source_category text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS barcode_needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE public.inventory ALTER COLUMN price DROP NOT NULL;
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_price_check;
ALTER TABLE public.inventory ADD CONSTRAINT inventory_price_check CHECK (price IS NULL OR price >= 0);
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_stock_level_check;
DROP INDEX IF EXISTS public.inventory_unit_name_size_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_source_ref_uidx
  ON public.inventory(source_ref) WHERE source_ref IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_unit_source_external_id_uidx
  ON public.inventory(unit, source_external_id) WHERE source_external_id IS NOT NULL;

ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_ref text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_id text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_category text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_barcode text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_cost_price numeric(12,2);
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_stock_level text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_min_stock numeric(12,2);
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_document text;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS source_page integer;
ALTER TABLE public.carwash_services ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT false;
ALTER TABLE public.carwash_services DROP CONSTRAINT IF EXISTS carwash_services_category_check;
ALTER TABLE public.carwash_services ADD CONSTRAINT carwash_services_category_check
  CHECK (category IN ('Wash', 'Interior', 'Exterior & Protection', 'Restoration', 'Engine',
    'Detailing', 'Special', 'Carpets and Rugs', 'Maintenance'));
CREATE UNIQUE INDEX IF NOT EXISTS carwash_services_source_ref_uidx
  ON public.carwash_services(source_ref) WHERE source_ref IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS carwash_services_source_id_uidx
  ON public.carwash_services(source_id) WHERE source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_import_reconciliation (
  source_ref text PRIMARY KEY,
  source_unit text NOT NULL CHECK (source_unit IN ('LOUNGE', 'STORE', 'CARWASH')),
  source_id text NOT NULL,
  record_type text NOT NULL CHECK (record_type IN ('PRODUCT', 'SERVICE')),
  source_document text NOT NULL,
  source_page integer NOT NULL,
  source_name text NOT NULL,
  source_category text NOT NULL,
  source_barcode text,
  source_sale_price numeric(12,2) NOT NULL,
  source_cost_price numeric(12,2) NOT NULL,
  source_stock_level text NOT NULL,
  source_min_stock numeric(12,2) NOT NULL,
  target_table text NOT NULL CHECK (target_table IN ('inventory', 'carwash_services')),
  target_id text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('created', 'updated')),
  previous_stock numeric(12,2),
  imported_stock numeric(12,2),
  needs_review boolean NOT NULL DEFAULT false,
  review_notes text,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_import_reconciliation_unit_idx
  ON public.inventory_import_reconciliation(source_unit, record_type);
ALTER TABLE public.inventory_import_reconciliation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventory_import_reconciliation_admin_read ON public.inventory_import_reconciliation;
CREATE POLICY inventory_import_reconciliation_admin_read ON public.inventory_import_reconciliation
  FOR SELECT TO authenticated USING (public.is_admin());
GRANT SELECT ON public.inventory_import_reconciliation TO authenticated;

CREATE TEMP TABLE ua_inventory_source_stage ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset({payload_sql}::jsonb) AS x(
  source_ref text, source_id text, name text, category text, unit text, barcode text,
  sale_price_kes numeric, cost_price_kes numeric, stock_level text, min_stock_alert numeric,
  record_type text, source_document text, source_page integer,
  barcode_needs_review boolean, missing_category boolean
);
ALTER TABLE ua_inventory_source_stage ADD PRIMARY KEY(source_ref);
CREATE TEMP TABLE ua_inventory_source_map (
  source_ref text PRIMARY KEY, target_id text NOT NULL, target_table text NOT NULL,
  previous_stock numeric(12,2), was_existing boolean NOT NULL
) ON COMMIT DROP;

-- Reuse rows only when their source reference, source ID, or normalized name is unambiguous.
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, i.id, 'inventory', i.stock_level, true
FROM ua_inventory_source_stage s JOIN public.inventory i ON i.source_ref = s.source_ref
WHERE s.record_type = 'PRODUCT';
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, i.id, 'inventory', i.stock_level, true
FROM ua_inventory_source_stage s JOIN public.inventory i
  ON i.unit = s.unit AND i.source_external_id = s.source_id
WHERE s.record_type = 'PRODUCT'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref);
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, i.id, 'inventory', i.stock_level, true
FROM ua_inventory_source_stage s JOIN public.inventory i
  ON i.unit = s.unit
 AND lower(btrim(coalesce(nullif(i.original_name, ''), i.name))) = lower(btrim(s.name))
WHERE s.record_type = 'PRODUCT'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref)
  AND (SELECT count(*) FROM ua_inventory_source_stage s2
       WHERE s2.record_type = 'PRODUCT' AND s2.unit = s.unit
         AND lower(btrim(s2.name)) = lower(btrim(s.name))) = 1
  AND (SELECT count(*) FROM public.inventory i2
       WHERE i2.unit = s.unit
         AND lower(btrim(coalesce(nullif(i2.original_name, ''), i2.name))) = lower(btrim(s.name))) = 1;

INSERT INTO public.inventory (
  id, name, original_name, category, price, cost_price, stock_level, min_stock, barcode,
  unit, archived, track_stock, is_active, needs_review, review_notes, source_ref,
  source_external_id, source_category, barcode_needs_review, created_at, updated_at
)
SELECT gen_random_uuid()::text, s.name, s.name, s.category, s.sale_price_kes, s.cost_price_kes,
  s.stock_level::numeric, s.min_stock_alert, nullif(s.barcode, ''), s.unit, false, true, true,
  s.missing_category OR s.barcode_needs_review,
  nullif(concat_ws('; ', CASE WHEN s.missing_category THEN 'Source category is blank' END,
    CASE WHEN s.barcode_needs_review THEN 'Barcode is displayed in scientific notation in the source PDF; exact digits cannot be recovered' END), ''),
  s.source_ref, s.source_id, s.category, s.barcode_needs_review, now(), now()
FROM ua_inventory_source_stage s
WHERE s.record_type = 'PRODUCT'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref)
RETURNING id, source_ref;

-- Map newly inserted product rows.
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, i.id, 'inventory', NULL, false
FROM ua_inventory_source_stage s JOIN public.inventory i ON i.source_ref = s.source_ref
WHERE s.record_type = 'PRODUCT'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref);

-- Match prior Car Wash services only when one source row and one existing service share the name.
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, c.id, 'carwash_services', NULL, true
FROM ua_inventory_source_stage s JOIN public.carwash_services c ON c.source_ref = s.source_ref
WHERE s.record_type = 'SERVICE';
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, c.id, 'carwash_services', NULL, true
FROM ua_inventory_source_stage s JOIN public.carwash_services c
  ON lower(btrim(c.name)) = lower(btrim(s.name))
WHERE s.record_type = 'SERVICE'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref)
  AND (SELECT count(*) FROM ua_inventory_source_stage s2
       WHERE s2.record_type = 'SERVICE' AND lower(btrim(s2.name)) = lower(btrim(s.name))) = 1
  AND (SELECT count(*) FROM public.carwash_services c2
       WHERE lower(btrim(c2.name)) = lower(btrim(s.name))) = 1;

INSERT INTO public.carwash_services (
  id, name, category, pricing_type, price, price_from, price_to, tiers,
  vehicle_size_pricing, currency, is_active, sort_order, commission,
  source_ref, source_id, source_category, source_barcode, source_cost_price,
  source_stock_level, source_min_stock, source_document, source_page, track_stock
)
SELECT 'pdf-' || s.source_id, s.name, s.category, 'fixed', s.sale_price_kes, NULL, NULL, NULL,
  NULL, 'KES', true, 1000 + s.source_page, 30, s.source_ref, s.source_id, s.category,
  nullif(s.barcode, ''), s.cost_price_kes, s.stock_level, s.min_stock_alert,
  s.source_document, s.source_page, false
FROM ua_inventory_source_stage s
WHERE s.record_type = 'SERVICE'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref);
INSERT INTO ua_inventory_source_map
SELECT s.source_ref, c.id, 'carwash_services', NULL, false
FROM ua_inventory_source_stage s JOIN public.carwash_services c ON c.source_ref = s.source_ref
WHERE s.record_type = 'SERVICE'
  AND NOT EXISTS (SELECT 1 FROM ua_inventory_source_map m WHERE m.source_ref = s.source_ref);

CREATE TEMP TABLE ua_inventory_first_import(source_ref text PRIMARY KEY) ON COMMIT DROP;
WITH inserted AS (
  INSERT INTO public.inventory_import_reconciliation (
    source_ref, source_unit, source_id, record_type, source_document, source_page,
    source_name, source_category, source_barcode, source_sale_price, source_cost_price,
    source_stock_level, source_min_stock, target_table, target_id, outcome,
    previous_stock, imported_stock, needs_review, review_notes
  )
  SELECT s.source_ref, s.unit, s.source_id, s.record_type, s.source_document, s.source_page,
    s.name, s.category, nullif(s.barcode, ''), s.sale_price_kes, s.cost_price_kes,
    s.stock_level, s.min_stock_alert, m.target_table, m.target_id,
    CASE WHEN m.was_existing THEN 'updated' ELSE 'created' END,
    m.previous_stock, CASE WHEN s.unit IN ('LOUNGE', 'STORE') THEN s.stock_level::numeric END,
    s.missing_category OR s.barcode_needs_review,
    nullif(concat_ws('; ', CASE WHEN s.missing_category THEN 'Source category is blank' END,
      CASE WHEN s.barcode_needs_review THEN 'Barcode is displayed in scientific notation in the source PDF; exact digits cannot be recovered' END), '')
  FROM ua_inventory_source_stage s JOIN ua_inventory_source_map m USING (source_ref)
  ON CONFLICT (source_ref) DO NOTHING
  RETURNING source_ref
)
INSERT INTO ua_inventory_first_import SELECT source_ref FROM inserted;

UPDATE public.inventory i SET
  name = s.name, original_name = s.name, category = s.category,
  price = s.sale_price_kes, cost_price = s.cost_price_kes,
  stock_level = CASE WHEN f.source_ref IS NOT NULL THEN s.stock_level::numeric ELSE i.stock_level END,
  min_stock = s.min_stock_alert, barcode = nullif(s.barcode, ''), source_ref = s.source_ref,
  source_external_id = s.source_id, source_category = s.category,
  track_stock = true, is_active = true,
  needs_review = s.missing_category OR s.barcode_needs_review,
  barcode_needs_review = s.barcode_needs_review,
  review_notes = nullif(concat_ws('; ', CASE WHEN s.missing_category THEN 'Source category is blank' END,
    CASE WHEN s.barcode_needs_review THEN 'Barcode is displayed in scientific notation in the source PDF; exact digits cannot be recovered' END), ''),
  updated_at = now()
FROM ua_inventory_source_stage s JOIN ua_inventory_source_map m USING (source_ref)
LEFT JOIN ua_inventory_first_import f USING (source_ref)
WHERE m.target_table = 'inventory' AND i.id = m.target_id
  AND f.source_ref IS NOT NULL;

UPDATE public.carwash_services c SET
  name = s.name, category = s.category, pricing_type = 'fixed', price = s.sale_price_kes,
  price_from = NULL, price_to = NULL, tiers = NULL, vehicle_size_pricing = NULL,
  source_ref = s.source_ref, source_id = s.source_id, source_category = s.category,
  source_barcode = nullif(s.barcode, ''), source_cost_price = s.cost_price_kes,
  source_stock_level = s.stock_level, source_min_stock = s.min_stock_alert,
  source_document = s.source_document, source_page = s.source_page,
  track_stock = false, updated_at = now()
FROM ua_inventory_source_stage s JOIN ua_inventory_source_map m USING (source_ref)
JOIN ua_inventory_first_import f USING (source_ref)
WHERE m.target_table = 'carwash_services' AND c.id = m.target_id
  AND f.source_ref IS NOT NULL;

-- Reconciliation table is the import audit trail; blank source categories and uncertain barcodes are flagged.
COMMENT ON TABLE public.inventory_import_reconciliation IS
  'Idempotent source-row audit and stock snapshot reconciliation for inventory PDF imports.';
'''
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(sql, encoding="utf-8")
    print(f"Generated {output_path} with {len(records)} source records")


if __name__ == "__main__":
    main()
