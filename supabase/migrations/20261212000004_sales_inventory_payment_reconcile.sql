
BEGIN;

-- ============================================================
-- PRODUCTION RECONCILIATION MIGRATION
-- Corrected payment_method references
-- Safe reporting: does not modify business records
-- ============================================================

-- 1. Create reconciliation history table
CREATE TABLE IF NOT EXISTS public.reconciliation_run (
    id BIGSERIAL PRIMARY KEY,
    run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    run_by TEXT NOT NULL DEFAULT 'system',
    status TEXT NOT NULL DEFAULT 'completed',
    total_orders INTEGER,
    paid_orders INTEGER,
    unpaid_orders INTEGER,
    total_revenue_kes NUMERIC,
    total_revenue_usd NUMERIC,
    inventory_sync_issues INTEGER,
    staff_assignment_issues INTEGER,
    payment_gaps TEXT[] DEFAULT '{}'::TEXT[],
    payment_breakdown JSONB DEFAULT '{}'::JSONB,
    notes TEXT DEFAULT ''
);

-- Add any newer report columns to an existing table.
ALTER TABLE public.reconciliation_run
    ADD COLUMN IF NOT EXISTS details JSONB DEFAULT '{}'::JSONB;

-- 2. Validate the core schema before running calculations.
DO $$
DECLARE
    v_missing TEXT[] := ARRAY[]::TEXT[];
    v_has_inventory_synced BOOLEAN;
    v_has_assigned_units BOOLEAN;
    v_has_role BOOLEAN;
    v_has_cashier_id BOOLEAN;
    v_has_inventory_archived BOOLEAN;
    v_total_orders INTEGER := 0;
    v_paid_orders INTEGER := 0;
    v_unpaid_orders INTEGER := 0;
    v_revenue_kes NUMERIC := 0;
    v_revenue_usd NUMERIC := 0;
    v_inventory_issues INTEGER := 0;
    v_staff_issues INTEGER := 0;
    v_payment_gaps TEXT[] := ARRAY[]::TEXT[];
    v_payment_breakdown JSONB := '{}'::JSONB;
    v_details JSONB := '{}'::JSONB;
    v_notes TEXT;
    v_count BIGINT := 0;
    v_inventory_count BIGINT := 0;
    v_profiles_count BIGINT := 0;
    v_active_inventory BIGINT := 0;
    v_active_profiles BIGINT := 0;
    v_carwash_jobs BIGINT := 0;
    v_commission_count BIGINT := 0;
    v_run_id BIGINT;
BEGIN
    -- Required tables
    IF to_regclass('public.orders') IS NULL THEN
        RAISE EXCEPTION 'Required table public.orders does not exist.';
    END IF;

    IF to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION 'Required table public.profiles does not exist.';
    END IF;

    -- Required orders columns
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'id'
    ) THEN
        v_missing := array_append(v_missing, 'orders.id');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'status'
    ) THEN
        v_missing := array_append(v_missing, 'orders.status');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'total'
    ) THEN
        v_missing := array_append(v_missing, 'orders.total');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'payment_method'
    ) THEN
        v_missing := array_append(v_missing, 'orders.payment_method');
    END IF;

    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION
            'Required database columns are missing: %. No reconciliation was performed.',
            array_to_string(v_missing, ', ');
    END IF;

    -- Detect optional columns.
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'inventory_synced'
    ) INTO v_has_inventory_synced;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'assigned_units'
    ) INTO v_has_assigned_units;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'role'
    ) INTO v_has_role;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'cashier_id'
    ) INTO v_has_cashier_id;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'inventory'
          AND column_name = 'archived'
    ) INTO v_has_inventory_archived;

    -- 3. Order counts.
    EXECUTE '
        SELECT
            COUNT(*)::INTEGER,
            COUNT(*) FILTER (WHERE status::TEXT = ''PAID'')::INTEGER,
            COUNT(*) FILTER (WHERE status::TEXT IS DISTINCT FROM ''PAID'')::INTEGER
        FROM public.orders
    '
    INTO v_total_orders, v_paid_orders, v_unpaid_orders;

    -- 4. Paid revenue.
    EXECUTE '
        SELECT COALESCE(SUM(total::NUMERIC), 0)
        FROM public.orders
        WHERE status::TEXT = ''PAID''
    '
    INTO v_revenue_kes;

    -- Approximate reporting conversion only.
    v_revenue_usd := ROUND(v_revenue_kes / 150, 2);

    -- 5. Inventory synchronization issues.
    IF v_has_inventory_synced THEN
        EXECUTE '
            SELECT COUNT(*)::INTEGER
            FROM public.orders
            WHERE status::TEXT = ''PAID''
              AND inventory_synced IS FALSE
        '
        INTO v_inventory_issues;
    ELSE
        v_inventory_issues := 0;
    END IF;

    -- 6. Staff assignment issues.
    IF v_has_role AND v_has_assigned_units THEN
        EXECUTE '
            SELECT COUNT(*)::INTEGER
            FROM public.profiles
            WHERE role::TEXT <> ''CLIENT''
              AND role IS NOT NULL
              AND (
                  assigned_units IS NULL
                  OR cardinality(assigned_units) = 0
              )
        '
        INTO v_staff_issues;
    ELSE
        v_staff_issues := 0;
    END IF;

    -- 7. Paid orders with missing payment methods.
    EXECUTE '
        SELECT COALESCE(array_agg(g.order_id), ARRAY[]::TEXT[])
        FROM (
            SELECT id::TEXT AS order_id
            FROM public.orders
            WHERE status::TEXT = ''PAID''
              AND (
                  payment_method IS NULL
                  OR BTRIM(payment_method::TEXT) = ''''
              )
            ORDER BY id::TEXT
            LIMIT 100
        ) AS g
    '
    INTO v_payment_gaps;

    -- 8. Payment-method revenue breakdown.
    EXECUTE '
        SELECT jsonb_build_object(
            ''cash'', COALESCE(SUM(
                CASE WHEN payment_method::TEXT ILIKE ''%CASH%''
                THEN total::NUMERIC ELSE 0 END
            ), 0),
            ''mpesa'', COALESCE(SUM(
                CASE WHEN payment_method::TEXT ILIKE ''%MPESA%''
                THEN total::NUMERIC ELSE 0 END
            ), 0),
            ''airtel'', COALESCE(SUM(
                CASE WHEN payment_method::TEXT ILIKE ''%AIRTEL%''
                THEN total::NUMERIC ELSE 0 END
            ), 0),
            ''card'', COALESCE(SUM(
                CASE WHEN payment_method::TEXT ILIKE ''%CARD%''
                THEN total::NUMERIC ELSE 0 END
            ), 0),
            ''other'', COALESCE(SUM(
                CASE
                    WHEN payment_method IS NOT NULL
                     AND payment_method::TEXT NOT ILIKE ''%CASH%''
                     AND payment_method::TEXT NOT ILIKE ''%MPESA%''
                     AND payment_method::TEXT NOT ILIKE ''%AIRTEL%''
                     AND payment_method::TEXT NOT ILIKE ''%CARD%''
                    THEN total::NUMERIC
                    ELSE 0
                END
            ), 0)
        )
        FROM public.orders
        WHERE status::TEXT = ''PAID''
    '
    INTO v_payment_breakdown;

    -- 9. Optional row counts.
    IF to_regclass('public.inventory') IS NOT NULL THEN
        EXECUTE 'SELECT COUNT(*) FROM public.inventory'
        INTO v_inventory_count;

        IF v_has_inventory_archived THEN
            EXECUTE '
                SELECT COUNT(*)
                FROM public.inventory
                WHERE archived IS FALSE
            '
            INTO v_active_inventory;
        ELSE
            v_active_inventory := v_inventory_count;
        END IF;
    END IF;

    EXECUTE 'SELECT COUNT(*) FROM public.profiles'
    INTO v_profiles_count;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'status'
    ) THEN
        EXECUTE '
            SELECT COUNT(*)
            FROM public.profiles
            WHERE status::TEXT = ''active''
        '
        INTO v_active_profiles;
    ELSE
        v_active_profiles := NULL;
    END IF;

    IF to_regclass('public.carwash_jobs') IS NOT NULL THEN
        EXECUTE 'SELECT COUNT(*) FROM public.carwash_jobs'
        INTO v_carwash_jobs;
    END IF;

    IF to_regclass('public.carwash_commission_ledger') IS NOT NULL THEN
        EXECUTE 'SELECT COUNT(*) FROM public.carwash_commission_ledger'
        INTO v_commission_count;
    END IF;

    -- 10. Detailed reconciliation information.
    v_details := jsonb_build_object(
        'unpaid_orders_total', v_unpaid_orders,
        'unpaid_orders_revenue', (
            SELECT COALESCE(SUM(total::NUMERIC), 0)
            FROM public.orders
            WHERE status::TEXT IS DISTINCT FROM 'PAID'
        ),
        'inventory_unsynced_paid', v_inventory_issues,
        'profiles_missing_units', v_staff_issues,
        'orders_no_payment_method', (
            SELECT COUNT(*)
            FROM public.orders
            WHERE status::TEXT = 'PAID'
              AND (
                  payment_method IS NULL
                  OR BTRIM(payment_method::TEXT) = ''
              )
        ),
        'payment_breakdown', v_payment_breakdown,
        'payment_gap_sample', to_jsonb(v_payment_gaps),
        'inventory_total', v_inventory_count,
        'inventory_active', v_active_inventory,
        'profiles_total', v_profiles_count,
        'profiles_active', v_active_profiles,
        'carwash_jobs', v_carwash_jobs,
        'carwash_commission_ledger', v_commission_count,
        'cashier_reference_check_available', v_has_cashier_id
    );

    -- Optional orphaned cashier reference check.
    IF v_has_cashier_id THEN
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'profiles'
              AND column_name = 'id'
        ) THEN
            EXECUTE '
                SELECT COUNT(*)
                FROM public.orders o
                WHERE o.cashier_id IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1
                      FROM public.profiles p
                      WHERE p.id::TEXT = o.cashier_id::TEXT
                  )
            '
            INTO v_count;

            v_details := v_details ||
                jsonb_build_object('orphaned_cashier_refs', v_count);
        END IF;
    END IF;

    -- 11. Build reconciliation notes.
    v_notes :=
        'Reconciliation completed. Total orders: ' || v_total_orders ||
        ', paid: ' || v_paid_orders ||
        ', unpaid: ' || v_unpaid_orders ||
        ', paid revenue: ' || v_revenue_kes || ' KES' ||
        ', inventory sync issues: ' || v_inventory_issues ||
        ', staff assignment issues: ' || v_staff_issues;

    -- 12. Record this execution.
    INSERT INTO public.reconciliation_run (
        run_by,
        status,
        total_orders,
        paid_orders,
        unpaid_orders,
        total_revenue_kes,
        total_revenue_usd,
        inventory_sync_issues,
        staff_assignment_issues,
        payment_gaps,
        payment_breakdown,
        notes,
        details
    )
    VALUES (
        'system',
        'completed',
        v_total_orders,
        v_paid_orders,
        v_unpaid_orders,
        v_revenue_kes,
        v_revenue_usd,
        v_inventory_issues,
        v_staff_issues,
        v_payment_gaps,
        v_payment_breakdown,
        v_notes,
        v_details
    )
    RETURNING id INTO v_run_id;

    -- 13. Optional recovery audit entry.
    -- Do not fail reconciliation if the optional audit table
    -- has a different schema or is not installed.
    IF to_regclass('public.recovery_audit') IS NOT NULL
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'source_table'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'snapshot_json'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'record_count'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'notes'
       )
    THEN
        BEGIN
            EXECUTE '
                INSERT INTO public.recovery_audit
                    (source_table, record_count, snapshot_json, notes)
                VALUES ($1, $2, $3, $4)
            '
            USING
                'reconciliation_report',
                1,
                jsonb_build_object(
                    'run_id', v_run_id,
                    'total_orders', v_total_orders,
                    'paid_orders', v_paid_orders,
                    'unpaid_orders', v_unpaid_orders,
                    'total_revenue_kes', v_revenue_kes,
                    'total_revenue_usd', v_revenue_usd,
                    'inventory_sync_issues', v_inventory_issues,
                    'staff_assignment_issues', v_staff_issues,
                    'payment_breakdown', v_payment_breakdown,
                    'details', v_details
                ),
                'Reconciliation summary generated';

        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE
                'Optional recovery_audit insert skipped: %', SQLERRM;
        END;
    END IF;

    RAISE NOTICE 'Reconciliation run % completed.', v_run_id;
END;
$$;

COMMIT;

-- ============================================================
-- 14. ADMIN REPORT: LATEST RECONCILIATION SUMMARY
-- ============================================================

SELECT
    id AS reconciliation_run_id,
    run_at,
    status,
    total_orders,
    paid_orders,
    unpaid_orders,
    total_revenue_kes,
    total_revenue_usd,
    inventory_sync_issues,
    staff_assignment_issues,
    payment_gaps,
    payment_breakdown,
    notes,
    details
FROM public.reconciliation_run
ORDER BY run_at DESC, id DESC
LIMIT 1;

-- ============================================================
-- 15. ADMIN REPORT: DETAILED GAP ANALYSIS
-- ============================================================

SELECT
    id AS reconciliation_run_id,
    run_at,
    jsonb_pretty(details) AS detailed_gap_analysis
FROM public.reconciliation_run
ORDER BY run_at DESC, id DESC
LIMIT 1;

-- ============================================================
-- 16. ADMIN REPORT: RECONCILIATION HISTORY
-- ============================================================

SELECT
    id,
    run_at,
    status,
    total_orders,
    paid_orders,
    unpaid_orders,
    total_revenue_kes,
    inventory_sync_issues,
    staff_assignment_issues
FROM public.reconciliation_run
ORDER BY run_at DESC, id DESC
LIMIT 20;

-- ============================================================
-- END OF RECONCILIATION MIGRATION
-- ============================================================
