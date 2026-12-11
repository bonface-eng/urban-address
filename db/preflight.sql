-- =============================================================================
-- db/preflight.sql (READ-ONLY)
-- Urban Auto Express — Pre-Migration Inspection Script for Supabase SQL Editor
-- =============================================================================
-- Safe to run BEFORE any pending repairs or migrations: uses information_schema,
-- pg_catalog, and to_jsonb() so it never fails on missing columns or tables.
-- Modifies ZERO rows and performs ZERO DDL.
-- =============================================================================

-- 1. Existing migration tracking registry check (Supabase CLI / Studio)
SELECT
  to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS has_supabase_schema_migrations_table,
  to_regclass('public.inventory') IS NOT NULL AS has_inventory,
  to_regclass('public.price_history') IS NOT NULL AS has_price_history,
  to_regclass('public.inventory_dedup_audit') IS NOT NULL AS has_inventory_dedup_audit,
  to_regclass('public.public_catalogue') IS NOT NULL AS has_public_catalogue,
  to_regclass('public.carwash_services') IS NOT NULL AS has_carwash_services,
  to_regclass('public.carwash_commission_ledger') IS NOT NULL AS has_carwash_commission_ledger;

-- 2. Expected columns checklist across inventory, orders, user_held_bills, carwash_jobs
WITH expected_cols(table_name, column_name) AS (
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
  e.table_name,
  e.column_name,
  EXISTS (
    SELECT 1
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = e.table_name
      AND c.column_name = e.column_name
  ) AS column_exists
FROM expected_cols e
ORDER BY e.table_name, e.column_name;

-- 3. Relevant indexes, functions, triggers, and constraints currently installed
SELECT
  idx.indexname,
  idx.tablename,
  idx.indexdef
FROM pg_indexes idx
WHERE idx.schemaname = 'public'
  AND idx.tablename IN ('inventory', 'orders', 'user_held_bills', 'carwash_jobs', 'carwash_commission_ledger', 'price_history')
ORDER BY idx.tablename, idx.indexname;

SELECT
  t.tgname AS trigger_name,
  c.relname AS table_name,
  p.proname AS function_name,
  t.tgenabled AS trigger_enabled_mode
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND NOT t.tgisinternal
  AND c.relname IN ('inventory', 'orders', 'user_held_bills', 'carwash_jobs', 'profiles')
ORDER BY c.relname, t.tgname;

SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin',
    'is_staff',
    'is_primary_super_admin',
    'protect_inventory_department_changes',
    'validate_order_product_department',
    'log_inventory_price_change',
    'create_paid_carwash_job',
    'protect_carwash_job_commission',
    'restore_store_inventory_20261206'
  )
ORDER BY p.proname;

-- 4. Duplicate inventory groups on (unit, lower(name), coalesce(size, ''))
-- Includes order & held-bill line item references (via JSON items[].productId).
WITH item_refs AS (
  SELECT
    elem ->> 'productId' AS product_id,
    count(*) FILTER (WHERE src = 'orders') AS order_ref_count,
    count(*) FILTER (WHERE src = 'held_bills') AS held_bill_ref_count
  FROM (
    SELECT 'orders' AS src, o.items FROM public.orders o
    UNION ALL
    SELECT 'held_bills' AS src, h.items FROM public.user_held_bills h
  ) s
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(s.items) = 'array' THEN s.items ELSE '[]'::jsonb END
  ) AS elem
  WHERE NULLIF(elem ->> 'productId', '') IS NOT NULL
  GROUP BY elem ->> 'productId'
),
dup_groups AS (
  SELECT
    i.unit,
    lower(i.name) AS norm_name,
    coalesce(i.size, '') AS norm_size,
    count(*) AS total_rows,
    count(*) FILTER (WHERE i.archived = false) AS non_archived_rows
  FROM public.inventory i
  GROUP BY i.unit, lower(i.name), coalesce(i.size, '')
  HAVING count(*) > 1
)
SELECT
  i.unit,
  lower(i.name) AS norm_name,
  coalesce(i.size, '') AS norm_size,
  d.total_rows,
  d.non_archived_rows,
  i.id,
  i.name,
  i.size,
  i.price,
  i.stock_level,
  i.archived,
  i.created_at,
  to_jsonb(i) ->> 'source_ref' AS source_ref,
  to_jsonb(i) ->> 'source_external_id' AS source_external_id,
  to_jsonb(i) ->> 'department' AS department,
  coalesce(r.order_ref_count, 0) AS order_ref_count,
  coalesce(r.held_bill_ref_count, 0) AS held_bill_ref_count
FROM public.inventory i
JOIN dup_groups d
  ON d.unit = i.unit
 AND d.norm_name = lower(i.name)
 AND d.norm_size = coalesce(i.size, '')
LEFT JOIN item_refs r ON r.product_id = i.id
ORDER BY d.non_archived_rows DESC, i.unit, lower(i.name), coalesce(i.size, ''),
         coalesce(r.order_ref_count, 0) DESC, (i.price IS NOT NULL) DESC, i.created_at ASC, i.id ASC;

-- 5. Case/whitespace near-duplicates in inventory (ignores trim/internal spaces)
SELECT
  i.unit,
  regexp_replace(lower(btrim(i.name)), '\s+', ' ', 'g') AS collapsed_name,
  lower(btrim(coalesce(i.size, ''))) AS collapsed_size,
  count(*) AS row_count,
  count(*) FILTER (WHERE i.archived = false) AS active_count,
  string_agg(i.id || ' (' || coalesce(i.size, '<NULL>') || ')', ', ' ORDER BY i.created_at, i.id) AS row_ids
FROM public.inventory i
GROUP BY i.unit, regexp_replace(lower(btrim(i.name)), '\s+', ' ', 'g'), lower(btrim(coalesce(i.size, '')))
HAVING count(*) FILTER (WHERE i.archived = false) > 1
ORDER BY i.unit, collapsed_name;

-- 6. Inspect orders and user_held_bills rows that would fail department CHECK constraints
SELECT
  'orders' AS table_name,
  count(*) AS total_rows,
  count(*) FILTER (WHERE NULLIF(to_jsonb(o) ->> 'department', '') IS NOT NULL) AS populated_department_rows,
  count(*) FILTER (
    WHERE NULLIF(to_jsonb(o) ->> 'department', '') IS NOT NULL
      AND (to_jsonb(o) ->> 'department') NOT IN ('CARWASH', 'LOUNGE', 'STORE', 'AUTO_ACCESSORIES')
  ) AS invalid_department_rows
FROM public.orders o
UNION ALL
SELECT
  'user_held_bills' AS table_name,
  count(*) AS total_rows,
  count(*) FILTER (WHERE NULLIF(to_jsonb(h) ->> 'department', '') IS NOT NULL) AS populated_department_rows,
  count(*) FILTER (
    WHERE NULLIF(to_jsonb(h) ->> 'department', '') IS NOT NULL
      AND (to_jsonb(h) ->> 'department') NOT IN ('CARWASH', 'LOUNGE', 'STORE', 'AUTO_ACCESSORIES')
  ) AS invalid_department_rows
FROM public.user_held_bills h;

-- 7. Inspect carwash_jobs & commission readiness
SELECT
  count(*) AS total_carwash_jobs,
  count(*) FILTER (WHERE (to_jsonb(j) ->> 'commission_verified') = 'true') AS verified_jobs,
  count(*) FILTER (WHERE coalesce((to_jsonb(j) ->> 'commission_verified'), 'false') <> 'true') AS unverified_or_legacy_jobs
FROM public.carwash_jobs j;
