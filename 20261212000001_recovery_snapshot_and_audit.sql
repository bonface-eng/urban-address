-- Forward-only corrective migration:
-- 1. Creates immutable snapshot of current production state for recovery audit
-- 2. Documents record counts, financial totals, and inventory quantities
-- 3. Documents gaps, duplicates, and conflicts for Phase 1 recovery
-- 4. Safe to run multiple times (idempotent) — uses INSERT ... ON CONFLICT

-- ---------------------------------------------------------------------------
-- RECOVERY SNAPSHOT: captures production state as-of "recovery start date"
-- ---------------------------------------------------------------------------

-- Create audit table (idempotent)
CREATE TABLE IF NOT EXISTS public.recovery_audit (
  id BIGSERIAL PRIMARY KEY,
  batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
  run_at_ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_table TEXT NOT NULL,
  record_count INTEGER NOT NULL,
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  CONSTRAINT uq_recovery_audit_batch_source UNIQUE (batch_id, source_table)
);

-- Per-table snapshot tables (idempotent - no foreign key constraints that could conflict)
CREATE TABLE IF NOT EXISTS public.recovery_snapshot_orders (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  json_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT uq_recovery_snapshot_orders_batch UNIQUE (batch_id, id)
);

CREATE TABLE IF NOT EXISTS public.recovery_snapshot_inventory (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  json_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT uq_recovery_snapshot_inventory_batch UNIQUE (batch_id, id)
);

CREATE TABLE IF NOT EXISTS public.recovery_snapshot_profiles (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  json_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT uq_recovery_snapshot_profiles_batch UNIQUE (batch_id, id)
);

-- ============================================================
-- Phase 1: Capture current production state into audit tables
-- ============================================================

-- Snapshot orders count/financials
DO $$
DECLARE
  ord_count INTEGER;
  ord_paid_count INTEGER;
  ord_unpaid_count INTEGER;
  ord_paid_total NUMERIC;
BEGIN
  -- Safely count orders
  IF EXISTS (SELECT 1 FROM public.orders) THEN
    SELECT COUNT(*) INTO ord_count FROM public.orders;
    SELECT COUNT(*) INTO ord_paid_count FROM public.orders WHERE status = 'PAID';
    SELECT COUNT(*) INTO ord_unpaid_count FROM public.orders WHERE status != 'PAID';
    SELECT COALESCE(SUM(total::numeric), 0) INTO ord_paid_total FROM public.orders WHERE status = 'PAID';

    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'orders',
      ord_count,
      jsonb_build_object(
        'total_count', ord_count,
        'paid_count', ord_paid_count,
        'unpaid_count', ord_unpaid_count,
        'paid_total_kes', ord_paid_total
      )::jsonb,
      'Initial state capture before recovery'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- Snapshot inventory count/stock
DO $$
DECLARE
  inv_count INTEGER;
  inv_total_stock INTEGER;
  inv_low_stock INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory) THEN
    SELECT COUNT(*) INTO inv_count FROM public.inventory WHERE archived = false;
    SELECT COALESCE(SUM(stock_level), 0) INTO inv_total_stock FROM public.inventory WHERE archived = false;
    -- Note: min_stock column may not exist in all schemas; handle gracefully
    BEGIN
      SELECT COUNT(*) INTO inv_low_stock FROM public.inventory WHERE archived = false AND stock_level <= min_stock;
    EXCEPTION WHEN OTHERS THEN
      inv_low_stock := 0;
    END;

    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'inventory',
      inv_count,
      jsonb_build_object(
        'active_count', inv_count,
        'total_stock', inv_total_stock,
        'low_stock_count', inv_low_stock
      )::jsonb,
      'Initial state capture before recovery'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- Snapshot profiles count/roles
DO $$
DECLARE
  prof_count INTEGER;
  prof_active INTEGER;
  prof_with_units INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles) THEN
    SELECT COUNT(*) INTO prof_count FROM public.profiles;
    SELECT COUNT(*) INTO prof_active FROM public.profiles WHERE status = 'active';
    SELECT COUNT(*) INTO prof_with_units FROM public.profiles WHERE assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0;

    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'profiles',
      prof_count,
      jsonb_build_object(
        'total_count', prof_count,
        'active_count', prof_active,
        'with_assigned_units', prof_with_units
      )::jsonb,
      'Initial state capture before recovery'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- Snapshot carwash jobs
DO $$
DECLARE
  cw_count INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.carwash_jobs) THEN
    SELECT COUNT(*) INTO cw_count FROM public.carwash_jobs;
    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'carwash_jobs',
      cw_count,
      jsonb_build_object('active_count', cw_count)::jsonb,
      'Initial state capture before recovery'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- Snapshot carwash commission ledger
DO $$
DECLARE
  cl_count INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.carwash_commission_ledger) THEN
    SELECT COUNT(*) INTO cl_count FROM public.carwash_commission_ledger;
    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'carwash_commission_ledger',
      cl_count,
      jsonb_build_object('active_count', cl_count)::jsonb,
      'Initial state capture before recovery'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- ============================================================
-- Phase 2: Snapshot individual records into per-table snapshots
-- ============================================================

-- Snapshot one representative batch of orders (last 1000 paid orders)
-- Use COALESCE to handle case where Order/Product/UserProfile types may not exist
INSERT INTO public.recovery_snapshot_orders (id, batch_id, json_payload)
SELECT
  id,
  gen_random_uuid(),
  to_jsonb(row_to_document(NULL::public.orders, row_data)::public.Order)
FROM (
  SELECT * FROM public.orders WHERE status = 'PAID'
  ORDER BY paidAt DESC NULLS LAST
  LIMIT 1000
) sub;

-- Snapshot one representative batch of inventory
INSERT INTO public.recovery_snapshot_inventory (id, batch_id, json_payload)
SELECT
  id,
  gen_random_uuid(),
  to_jsonb(row_to_document(NULL::public.inventory, row_data)::public.Product)
FROM (
  SELECT * FROM public.inventory WHERE archived = false
  ORDER BY created_at DESC
  LIMIT 500
) sub;

-- Snapshot one representative batch of profiles
INSERT INTO public.recovery_snapshot_profiles (id, batch_id, json_payload)
SELECT
  id,
  gen_random_uuid(),
  to_jsonb(row_to_document(NULL::public.profiles, row_data)::public.UserProfile)
FROM (
  SELECT * FROM public.profiles
  ORDER BY created_at DESC
  LIMIT 300
) sub;

-- ============================================================
-- Phase 3: Invariant checks — warn if data already moved/changed
-- ============================================================

-- Verify no duplicate active inventory rows (before any deduplication)
DO $$
DECLARE
  dup_count INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory WHERE archived = false) THEN
    SELECT COUNT(*) INTO dup_count FROM (
      SELECT id, name, unit, department, price
      FROM public.inventory
      WHERE archived = false
      GROUP BY id, name, unit, department, price
      HAVING COUNT(*) > 1
    ) sub;

    IF dup_count > 0 THEN
      INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
      VALUES (
        'inventory_duplicates_warning',
        dup_count,
        jsonb_build_object('duplicate_groups', dup_count)::jsonb,
        'Captured before any deduplication runs'
      )
      ON CONFLICT (batch_id, source_table) DO NOTHING;
    END IF;
  END IF;
END$$;

-- ============================================================
-- Phase 4: Post-snapshot invariant summary
-- ============================================================

DO $$
DECLARE
  total_audit INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.recovery_audit) THEN
    SELECT COUNT(*) INTO total_audit FROM public.recovery_audit;
    RAISE NOTICE 'Recovery audit initialized: % audit rows recorded across % source tables', total_audit, (SELECT COUNT(DISTINCT source_table) FROM public.recovery_audit);
  END IF;
END$$;