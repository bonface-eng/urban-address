-- =============================================================================
-- db/verify.sql (READ-ONLY, tolerant of not-yet-applied migrations)
-- Run in the Supabase SQL Editor. Safe to run before, during and after the
-- migration chain: missing objects are reported as 'MISSING: ...' instead of
-- aborting the script.
-- Guarded sections return their result as XML text in a single "result" cell;
-- click the cell to read it. An empty <row> list means "no rows".
-- =============================================================================

-- 0. READINESS SUMMARY: what exists right now
SELECT
  to_regclass('public.inventory')                 IS NOT NULL AS inventory,
  to_regclass('public.price_history')             IS NOT NULL AS price_history,
  to_regclass('public.inventory_dedup_audit')     IS NOT NULL AS inventory_dedup_audit,
  to_regclass('public.carwash_services')          IS NOT NULL AS carwash_services,
  to_regclass('public.carwash_commission_ledger') IS NOT NULL AS carwash_commission_ledger,
  to_regclass('public.public_catalogue')          IS NOT NULL AS public_catalogue,
  to_regclass('public.user_held_bills')           IS NOT NULL AS user_held_bills,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema='public' AND table_name='carwash_jobs'
            AND column_name='commission_verified')            AS carwash_jobs_commission_verified,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema='public' AND table_name='inventory'
            AND column_name='department')                     AS inventory_department;

-- 1. Partial unique index exists with WHERE (archived = false)
SELECT
  indexname,
  indexdef,
  (indexdef ILIKE '%WHERE (archived = false)%') AS is_partial_non_archived_index
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'inventory'
  AND indexname = 'inventory_unit_name_size_uidx';
-- If this returns no rows, the index has not been created yet.

-- 2. ZERO non-archived duplicate keys should remain (expect 0 rows)
SELECT
  unit,
  lower(name) AS norm_name,
  coalesce(size::text, '') AS norm_size,
  count(*) AS active_count
FROM public.inventory
WHERE archived = false
GROUP BY unit, lower(name), coalesce(size::text, '')
HAVING count(*) > 1;

-- 3a. Required tables / views
WITH req_objects(object_kind, object_name) AS (
  VALUES
    ('table', 'public.inventory'),
    ('table', 'public.price_history'),
    ('table', 'public.inventory_dedup_audit'),
    ('table', 'public.carwash_services'),
    ('table', 'public.carwash_commission_ledger'),
    ('view',  'public.public_catalogue')
)
SELECT object_kind, object_name, to_regclass(object_name) IS NOT NULL AS exists_in_db
FROM req_objects;

-- 3b. Required columns
WITH req_cols(table_name, column_name) AS (
  VALUES
    ('inventory', 'original_name'),
    ('inventory', 'subcategory'),
    ('inventory', 'track_stock'),
    ('inventory', 'is_active'),
    ('inventory', 'needs_review'),
    ('inventory', 'review_notes'),
    ('inventory', 'source_ref'),
    ('inventory', 'source_external_id'),
    ('inventory', 'updated_by'),
    ('inventory', 'department'),
    ('orders', 'department'),
    ('user_held_bills', 'department'),
    ('carwash_jobs', 'commission_verified'),
    ('carwash_jobs', 'commission_reversed_amount')
)
SELECT
  r.table_name,
  r.column_name,
  c.is_nullable,
  c.data_type,
  (c.column_name IS NOT NULL) AS exists_in_db
FROM req_cols r
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = r.table_name
 AND c.column_name = r.column_name
ORDER BY r.table_name, r.column_name;

-- 3c. Constraints and validation state
SELECT
  conrelid::regclass AS table_name,
  conname AS constraint_name,
  convalidated AS is_validated,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND conname IN (
    'inventory_department_check',
    'orders_department_check',
    'user_held_bills_department_check',
    'inventory_price_check'
  )
ORDER BY table_name, constraint_name;

-- 4. Required triggers present and enabled ('O' = enabled)
SELECT
  c.relname AS table_name,
  t.tgname AS trigger_name,
  p.proname AS function_name,
  t.tgenabled AS enabled_flag
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND NOT t.tgisinternal
  AND t.tgname IN (
    'trg_inventory_price_change',
    'trg_protect_inventory_department_changes',
    'trg_validate_order_product_department',
    'trg_validate_held_bill_product_department',
    'trg_create_paid_carwash_job',
    'trg_protect_carwash_job_commission',
    'trg_reverse_carwash_commission_on_refund',
    'trg_sync_order_items'
  )
ORDER BY c.relname, t.tgname;

-- 5a. Inventory counts (works on any schema version)
SELECT
  unit,
  count(*) FILTER (WHERE archived = false) AS non_archived_count,
  count(*) FILTER (WHERE archived = true)  AS archived_count,
  count(*)                                 AS total_rows
FROM public.inventory
GROUP BY unit
ORDER BY unit;

-- 5b. Inventory counts by department and source batch (needs department + source_ref)
SELECT CASE
  WHEN (SELECT count(*) FROM information_schema.columns
        WHERE table_schema='public' AND table_name='inventory'
          AND column_name IN ('department','source_ref')) = 2
  THEN query_to_xml($q$
    SELECT
      unit,
      department,
      count(*) FILTER (WHERE archived = false) AS active_or_non_archived_count,
      count(*) FILTER (WHERE archived = true)  AS archived_count,
      count(*) FILTER (WHERE source_ref LIKE 'UAX-AUD-929831#%') AS lounge_uax_rows,
      count(*) FILTER (WHERE source_ref LIKE 'UAX-AUD-957188#%') AS store_uax_rows,
      count(*) FILTER (WHERE source_ref LIKE 'INVENTORY-PDF:%')  AS pdf_source_rows
    FROM public.inventory
    GROUP BY unit, department
    ORDER BY unit, department
  $q$, true, false, '')::text
  ELSE 'MISSING: inventory.department and/or inventory.source_ref not created yet. Run the inventory schema + department migrations first.'
END AS result;

-- 5c. Dedup audit trail (needs inventory_dedup_audit)
SELECT CASE
  WHEN to_regclass('public.inventory_dedup_audit') IS NOT NULL
  THEN query_to_xml($q$
    SELECT
      unit, normalized_name, normalized_size, survivor_id, loser_id,
      survivor_stock_before, loser_stock, survivor_stock_after,
      survivor_price, loser_price, order_ref_count, policy_note, deduped_at
    FROM public.inventory_dedup_audit
    ORDER BY deduped_at DESC, unit, normalized_name
  $q$, true, false, '')::text
  ELSE 'MISSING: public.inventory_dedup_audit does not exist. The inventory dedup migration has not been applied yet.'
END AS result;

-- 6. Orphaned product references from orders / held bills (expect orphan_refs = 0)
SELECT CASE
  WHEN to_regclass('public.orders') IS NOT NULL
   AND to_regclass('public.user_held_bills') IS NOT NULL
   AND to_regclass('public.carwash_services') IS NOT NULL
   AND to_regclass('public.inventory') IS NOT NULL
  THEN query_to_xml($q$
    WITH referenced_ids AS (
      SELECT 'orders' AS src, o.id::text AS doc_id, elem ->> 'productId' AS product_id
      FROM public.orders o
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END
      ) AS elem
      UNION ALL
      SELECT 'user_held_bills', h.id::text, elem ->> 'productId'
      FROM public.user_held_bills h
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(h.items) = 'array' THEN h.items ELSE '[]'::jsonb END
      ) AS elem
    ),
    orphans AS (
      SELECT r.*
      FROM referenced_ids r
      WHERE NULLIF(r.product_id, '') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.inventory i WHERE i.id::text = r.product_id)
        AND NOT EXISTS (SELECT 1 FROM public.carwash_services s WHERE s.id::text = r.product_id)
    )
    SELECT count(*) AS orphan_refs,
           left(string_agg(src || ':' || doc_id || ':' || product_id, ', '), 2000) AS sample
    FROM orphans
  $q$, true, false, '')::text
  ELSE 'MISSING: one of orders / user_held_bills / carwash_services / inventory does not exist.'
END AS result;

-- 7. Sales History commission objects
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name='carwash_jobs'
                 AND column_name='commission_verified')
   AND to_regclass('public.carwash_commission_ledger') IS NOT NULL
  THEN query_to_xml($q$
    SELECT
      count(*) AS total_jobs,
      count(*) FILTER (WHERE commission_verified = true) AS verified_jobs,
      (SELECT count(*) FROM public.carwash_commission_ledger) AS commission_ledger_entries
    FROM public.carwash_jobs
  $q$, true, false, '')::text
  ELSE 'MISSING: carwash_jobs.commission_verified and/or carwash_commission_ledger not created yet. Run the commission migration first. This is also why Sales History shows "Commission ledger unavailable".'
END AS result;

-- 8a. RLS flags
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'inventory', 'price_history', 'inventory_dedup_audit', 'orders',
    'order_items', 'user_held_bills', 'carwash_jobs', 'carwash_services',
    'carwash_commission_ledger', 'profiles'
  )
ORDER BY c.relname;

-- 8b. Grants for anon / authenticated
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated')
  AND table_name IN (
    'public_catalogue', 'inventory', 'price_history', 'inventory_dedup_audit',
    'carwash_services', 'carwash_commission_ledger', 'orders'
  )
GROUP BY table_name, grantee
ORDER BY table_name, grantee;