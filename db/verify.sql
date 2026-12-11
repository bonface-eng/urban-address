-- =============================================================================
-- db/verify.sql (READ-ONLY)
-- Urban Auto Express — Post-Migration Verification Script for Supabase SQL Editor
-- =============================================================================
-- Run AFTER completing the ordered migration chain in docs/migration-run-order.md.
-- All checks are read-only SELECT assertions.
-- =============================================================================

-- 1. Verify partial unique index exists with WHERE (archived = false)
SELECT
  indexname,
  indexdef,
  (indexdef ILIKE '%WHERE (archived = false)%') AS is_partial_non_archived_index
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'inventory'
  AND indexname = 'inventory_unit_name_size_uidx';

-- 2. Prove ZERO non-archived duplicate keys remain on the unique index expression
SELECT
  unit,
  lower(name) AS norm_name,
  coalesce(size, '') AS norm_size,
  count(*) AS active_count
FROM public.inventory
WHERE archived = false
GROUP BY unit, lower(name), coalesce(size, '')
HAVING count(*) > 1;

-- 3. Verify all required tables, views, columns, and validated constraints exist
WITH req_objects(object_kind, object_name) AS (
  VALUES
    ('table', 'public.inventory'),
    ('table', 'public.price_history'),
    ('table', 'public.inventory_dedup_audit'),
    ('table', 'public.carwash_services'),
    ('table', 'public.carwash_commission_ledger'),
    ('view', 'public.public_catalogue')
)
SELECT
  object_kind,
  object_name,
  to_regclass(object_name) IS NOT NULL AS exists_in_db
FROM req_objects;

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

-- 4. Verify required triggers are present and enabled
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

-- 5. Verify inventory counts, source batches, archived losers, and dedup audit trail
SELECT
  unit,
  department,
  count(*) FILTER (WHERE archived = false) AS active_or_non_archived_count,
  count(*) FILTER (WHERE archived = true) AS archived_count,
  count(*) FILTER (WHERE source_ref LIKE 'UAX-AUD-929831#%') AS lounge_uax_rows,
  count(*) FILTER (WHERE source_ref LIKE 'UAX-AUD-957188#%') AS store_uax_rows,
  count(*) FILTER (WHERE source_ref LIKE 'INVENTORY-PDF:%') AS pdf_source_rows
FROM public.inventory
GROUP BY unit, department
ORDER BY unit, department;

SELECT
  unit,
  normalized_name,
  normalized_size,
  survivor_id,
  loser_id,
  survivor_stock_before,
  loser_stock,
  survivor_stock_after,
  survivor_price,
  loser_price,
  order_ref_count,
  policy_note,
  deduped_at
FROM public.inventory_dedup_audit
ORDER BY deduped_at DESC, unit, normalized_name;

-- 6. Prove ZERO orphaned references from orders.items or user_held_bills.items
-- Expect 0 rows returned.
WITH referenced_ids AS (
  SELECT 'orders' AS src, o.id AS doc_id, elem ->> 'productId' AS product_id, elem ->> 'name' AS item_name
  FROM public.orders o
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END
  ) AS elem
  UNION ALL
  SELECT 'user_held_bills' AS src, h.id AS doc_id, elem ->> 'productId' AS product_id, elem ->> 'name' AS item_name
  FROM public.user_held_bills h
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(h.items) = 'array' THEN h.items ELSE '[]'::jsonb END
  ) AS elem
)
SELECT r.src, r.doc_id, r.product_id, r.item_name
FROM referenced_ids r
WHERE NULLIF(r.product_id, '') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.inventory i WHERE i.id = r.product_id)
  AND NOT EXISTS (SELECT 1 FROM public.carwash_services s WHERE s.id = r.product_id)
ORDER BY r.src, r.doc_id;

-- 7. Verify Sales History commission objects & profile linkage
SELECT
  count(*) AS total_jobs,
  count(*) FILTER (WHERE commission_verified = true) AS verified_jobs,
  coalesce((SELECT count(*) FROM public.carwash_commission_ledger), 0) AS commission_ledger_entries
FROM public.carwash_jobs;

-- 8. Verify RLS enabled flags, active policies, and role grants
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'inventory',
    'price_history',
    'inventory_dedup_audit',
    'orders',
    'order_items',
    'user_held_bills',
    'carwash_jobs',
    'carwash_services',
    'carwash_commission_ledger',
    'profiles'
  )
ORDER BY c.relname;

SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated')
  AND table_name IN (
    'public_catalogue',
    'inventory',
    'price_history',
    'inventory_dedup_audit',
    'carwash_services',
    'carwash_commission_ledger',
    'orders'
  )
GROUP BY table_name, grantee
ORDER BY table_name, grantee;
