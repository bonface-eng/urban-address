
BEGIN;

-- ============================================================
-- FINAL SYSTEM VERIFICATION MIGRATION
--
-- Correct column names:
--   orders.cashier_id
--   orders.payment_method
--
-- Checks:
--   1. Inventory-to-profile relationships
--   2. Order-to-cashier relationships
--   3. Payment method coverage
--   4. Inventory stock anomalies and valuation
--   5. Dashboard totals
--   6. RLS enabled status
--
-- This migration is READ-ONLY against business records.
-- It creates a temporary report table for the final output.
-- ============================================================

-- Temporary output table for this execution.
CREATE TEMP TABLE IF NOT EXISTS final_verification_output (
    data JSONB
) ON COMMIT DROP;

TRUNCATE TABLE pg_temp.final_verification_output;

DO $$
DECLARE
    -- Schema detection
    v_has_orders BOOLEAN;
    v_has_profiles BOOLEAN;
    v_has_inventory BOOLEAN;
    v_has_carwash_jobs BOOLEAN;

    v_has_order_id BOOLEAN;
    v_has_order_status BOOLEAN;
    v_has_order_total BOOLEAN;
    v_has_cashier_id BOOLEAN;
    v_has_payment_method BOOLEAN;

    v_has_profile_id BOOLEAN;
    v_has_profile_role BOOLEAN;
    v_has_assigned_units BOOLEAN;
    v_assigned_units_is_array BOOLEAN;

    v_has_archived BOOLEAN;
    v_has_stock_level BOOLEAN;
    v_has_min_stock BOOLEAN;
    v_has_price BOOLEAN;

    -- Profile metrics
    v_total_profiles BIGINT := 0;
    v_profiles_with_units BIGINT := 0;
    v_profiles_missing_units BIGINT := 0;
    v_profiles_matched_to_orders BIGINT := 0;
    v_profiles_with_correct_units BIGINT := 0;

    -- Order metrics
    v_total_orders BIGINT := 0;
    v_total_paid_orders BIGINT := 0;
    v_orphaned_orders BIGINT := 0;
    v_unassigned_paid_orders BIGINT := 0;

    -- Payment metrics
    v_cash_payments BIGINT := 0;
    v_mpesa_payments BIGINT := 0;
    v_airtel_payments BIGINT := 0;
    v_card_payments BIGINT := 0;
    v_no_payment_method BIGINT := 0;

    -- Inventory metrics
    v_inventory_total BIGINT := 0;
    v_negative_stock BIGINT := 0;
    v_below_min_stock BIGINT := 0;
    v_out_of_stock BIGINT := 0;
    v_inventory_total_stock NUMERIC := 0;
    v_inventory_value_kes NUMERIC := 0;
    v_inventory_value_usd NUMERIC := 0;

    -- Dashboard metrics
    v_dashboard_sales_kes NUMERIC := 0;
    v_dashboard_paid_orders BIGINT := 0;
    v_carwash_jobs_total BIGINT := 0;

    -- RLS metrics
    v_rls_status JSONB := '{}'::JSONB;

    -- General
    v_inventory_filter TEXT := 'TRUE';
    v_report JSONB;
    v_verification_status TEXT := 'OK-AllSystems-Go';
    v_timestamp TIMESTAMPTZ := NOW();

BEGIN

    -- ========================================================
    -- 1. VERIFY REQUIRED TABLES
    -- ========================================================

    v_has_orders := to_regclass('public.orders') IS NOT NULL;
    v_has_profiles := to_regclass('public.profiles') IS NOT NULL;
    v_has_inventory := to_regclass('public.inventory') IS NOT NULL;
    v_has_carwash_jobs := to_regclass('public.carwash_jobs') IS NOT NULL;

    IF NOT v_has_orders THEN
        RAISE EXCEPTION
            'Required table public.orders does not exist. Verification stopped.';
    END IF;

    IF NOT v_has_profiles THEN
        RAISE EXCEPTION
            'Required table public.profiles does not exist. Verification stopped.';
    END IF;

    -- ========================================================
    -- 2. DETECT ACTUAL COLUMN NAMES
    -- ========================================================

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'id'
    ) INTO v_has_order_id;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'status'
    ) INTO v_has_order_status;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'total'
    ) INTO v_has_order_total;

    -- Correct database column name: cashier_id
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'cashier_id'
    ) INTO v_has_cashier_id;

    -- Correct database column name: payment_method
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'payment_method'
    ) INTO v_has_payment_method;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'id'
    ) INTO v_has_profile_id;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'role'
    ) INTO v_has_profile_role;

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
          AND column_name = 'assigned_units'
          AND data_type = 'ARRAY'
    ) INTO v_assigned_units_is_array;

    IF NOT v_has_order_status OR NOT v_has_order_total THEN
        RAISE EXCEPTION
            'Required columns orders.status or orders.total are missing. Verification stopped.';
    END IF;

    IF NOT v_has_profile_id THEN
        RAISE EXCEPTION
            'Required column profiles.id is missing. Verification stopped.';
    END IF;

    -- Inventory column detection.
    IF v_has_inventory THEN

        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'inventory'
              AND column_name = 'archived'
              AND data_type = 'boolean'
        ) INTO v_has_archived;

        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'inventory'
              AND column_name = 'stock_level'
        ) INTO v_has_stock_level;

        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'inventory'
              AND column_name = 'min_stock'
        ) INTO v_has_min_stock;

        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'inventory'
              AND column_name = 'price'
        ) INTO v_has_price;

        IF v_has_archived THEN
            v_inventory_filter := 'archived IS FALSE';
        END IF;

    END IF;

    -- ========================================================
    -- 3. VERIFY PROFILE / ASSIGNED UNIT RELATIONSHIPS
    -- ========================================================

    EXECUTE
        'SELECT COUNT(*) FROM public.profiles'
    INTO v_total_profiles;

    IF v_has_assigned_units AND v_assigned_units_is_array THEN

        EXECUTE $q$
            SELECT
                COUNT(*) FILTER (
                    WHERE assigned_units IS NOT NULL
                      AND cardinality(assigned_units) > 0
                ),
                COUNT(*) FILTER (
                    WHERE assigned_units IS NULL
                       OR cardinality(assigned_units) = 0
                )
            FROM public.profiles
        $q$
        INTO
            v_profiles_with_units,
            v_profiles_missing_units;

        IF v_has_profile_role THEN

            -- Role comparisons are grouped to avoid OR precedence errors.
            EXECUTE $q$
                SELECT COUNT(*)
                FROM public.profiles p
                WHERE
                    (
                        UPPER(p.role::TEXT) IN (
                            'CASHIER',
                            'MANAGER',
                            'SUPERVISOR'
                        )
                        AND cardinality(p.assigned_units) >= 3
                    )
                    OR
                    (
                        UPPER(p.role::TEXT) IN (
                            'STOREKEEPER',
                            'ATTENDANT',
                            'KITCHEN'
                        )
                        AND cardinality(p.assigned_units) >= 1
                    )
            $q$
            INTO v_profiles_with_correct_units;

        END IF;

    END IF;

    -- Match profiles to orders using the actual cashier_id column.
    IF v_has_cashier_id AND v_has_order_id THEN

        EXECUTE $q$
            SELECT COUNT(*)
            FROM public.profiles p
            WHERE EXISTS (
                SELECT 1
                FROM public.orders o
                WHERE o.cashier_id::TEXT = p.id::TEXT
            )
        $q$
        INTO v_profiles_matched_to_orders;

    END IF;

    -- ========================================================
    -- 4. VERIFY ORDER / CASHIER RELATIONSHIPS
    -- ========================================================

    EXECUTE
        'SELECT COUNT(*) FROM public.orders'
    INTO v_total_orders;

    EXECUTE $q$
        SELECT COUNT(*)
        FROM public.orders
        WHERE status::TEXT = 'PAID'
    $q$
    INTO v_total_paid_orders;

    IF v_has_cashier_id THEN

        EXECUTE $q$
            SELECT COUNT(*)
            FROM public.orders o
            WHERE o.cashier_id IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.profiles p
                  WHERE p.id::TEXT = o.cashier_id::TEXT
              )
        $q$
        INTO v_orphaned_orders;

        EXECUTE $q$
            SELECT COUNT(*)
            FROM public.orders
            WHERE status::TEXT = 'PAID'
              AND cashier_id IS NULL
        $q$
        INTO v_unassigned_paid_orders;

    END IF;

    -- ========================================================
    -- 5. VERIFY PAYMENT METHOD COVERAGE
    -- ========================================================

    IF v_has_payment_method THEN

        EXECUTE $q$
            SELECT
                COUNT(*) FILTER (
                    WHERE payment_method::TEXT ILIKE '%CASH%'
                ),
                COUNT(*) FILTER (
                    WHERE payment_method::TEXT ILIKE '%MPESA%'
                ),
                COUNT(*) FILTER (
                    WHERE payment_method::TEXT ILIKE '%AIRTEL%'
                ),
                COUNT(*) FILTER (
                    WHERE payment_method::TEXT ILIKE '%CARD%'
                       OR payment_method::TEXT ILIKE '%CREDIT%'
                ),
                COUNT(*) FILTER (
                    WHERE status::TEXT = 'PAID'
                      AND (
                          payment_method IS NULL
                          OR BTRIM(payment_method::TEXT) = ''
                      )
                )
            FROM public.orders
        $q$
        INTO
            v_cash_payments,
            v_mpesa_payments,
            v_airtel_payments,
            v_card_payments,
            v_no_payment_method;

    END IF;

    -- ========================================================
    -- 6. VERIFY INVENTORY STOCK LEVELS
    -- ========================================================

    IF v_has_inventory THEN

        EXECUTE
            'SELECT COUNT(*) FROM public.inventory'
        INTO v_inventory_total;

        IF v_has_stock_level THEN

            EXECUTE FORMAT(
                'SELECT
                    COUNT(*) FILTER (
                        WHERE stock_level::NUMERIC < 0
                    ),
                    COUNT(*) FILTER (
                        WHERE stock_level::NUMERIC = 0
                    ),
                    COALESCE(SUM(stock_level::NUMERIC), 0)
                 FROM public.inventory
                 WHERE %s',
                v_inventory_filter
            )
            INTO
                v_negative_stock,
                v_out_of_stock,
                v_inventory_total_stock;

            IF v_has_min_stock THEN

                EXECUTE FORMAT(
                    'SELECT COUNT(*)
                     FROM public.inventory
                     WHERE %s
                       AND stock_level::NUMERIC > 0
                       AND stock_level::NUMERIC <= min_stock::NUMERIC',
                    v_inventory_filter
                )
                INTO v_below_min_stock;

            END IF;

            IF v_has_price THEN

                EXECUTE FORMAT(
                    'SELECT COALESCE(
                        SUM(price::NUMERIC * stock_level::NUMERIC),
                        0
                     )
                     FROM public.inventory
                     WHERE %s',
                    v_inventory_filter
                )
                INTO v_inventory_value_kes;

                v_inventory_value_usd :=
                    ROUND(v_inventory_value_kes / 150, 2);

            END IF;

        END IF;

    END IF;

    -- ========================================================
    -- 7. VERIFY DASHBOARD TOTALS
    -- ========================================================

    EXECUTE $q$
        SELECT
            COALESCE(SUM(total::NUMERIC), 0),
            COUNT(*)
        FROM public.orders
        WHERE status::TEXT = 'PAID'
    $q$
    INTO
        v_dashboard_sales_kes,
        v_dashboard_paid_orders;

    IF v_has_carwash_jobs THEN
        EXECUTE
            'SELECT COUNT(*) FROM public.carwash_jobs'
        INTO v_carwash_jobs_total;
    END IF;

    -- ========================================================
    -- 8. CHECK RLS ENABLEMENT
    -- ========================================================

    SELECT COALESCE(
        jsonb_object_agg(
            table_name,
            jsonb_build_object(
                'rls_enabled', rls_enabled,
                'force_rls', force_rls
            )
        ),
        '{}'::JSONB
    )
    INTO v_rls_status
    FROM (
        SELECT
            c.relname AS table_name,
            c.relrowsecurity AS rls_enabled,
            c.relforcerowsecurity AS force_rls
        FROM pg_class c
        JOIN pg_namespace n
          ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p')
          AND c.relname IN (
              'orders',
              'profiles',
              'inventory',
              'recovery_audit'
          )
    ) r;

    -- ========================================================
    -- 9. DETERMINE VERIFICATION STATUS
    -- ========================================================

    IF v_orphaned_orders > 0 THEN
        v_verification_status := 'WARNING-OrphanedOrders';

    ELSIF v_no_payment_method > 0 THEN
        v_verification_status := 'WARNING-PaymentGaps';

    ELSIF v_negative_stock > 0 THEN
        v_verification_status := 'WARNING-NegativeInventory';

    ELSIF v_below_min_stock > 0 THEN
        v_verification_status := 'WARNING-LowInventory';

    ELSIF v_unassigned_paid_orders > 0 THEN
        v_verification_status := 'WARNING-UnassignedPaidOrders';

    ELSIF v_profiles_missing_units > 0 THEN
        v_verification_status := 'WARNING-MissingProfileUnits';

    END IF;

    -- ========================================================
    -- 10. BUILD COMPLETE VERIFICATION REPORT
    -- ========================================================

    v_report := jsonb_build_object(

        'verification_timestamp', v_timestamp,

        'verification_status', v_verification_status,

        'profiles', jsonb_build_object(
            'total_profiles', v_total_profiles,
            'profiles_with_assigned_units', v_profiles_with_units,
            'profiles_missing_units', v_profiles_missing_units,
            'profiles_matched_to_orders', v_profiles_matched_to_orders,
            'profiles_with_expected_role_units',
                v_profiles_with_correct_units,
            'assigned_units_column_available', v_has_assigned_units,
            'assigned_units_is_array', v_assigned_units_is_array
        ),

        'orders', jsonb_build_object(
            'total_orders', v_total_orders,
            'paid_orders', v_total_paid_orders,
            'orphaned_orders', v_orphaned_orders,
            'unassigned_paid_orders', v_unassigned_paid_orders,
            'cashier_id_column_available', v_has_cashier_id
        ),

        'payments', jsonb_build_object(
            'cash_payments', v_cash_payments,
            'mpesa_payments', v_mpesa_payments,
            'airtel_payments', v_airtel_payments,
            'card_payments', v_card_payments,
            'paid_orders_without_payment_method', v_no_payment_method,
            'payment_method_column_available', v_has_payment_method
        ),

        'inventory', jsonb_build_object(
            'inventory_table_available', v_has_inventory,
            'total_inventory_records', v_inventory_total,
            'negative_stock_levels', v_negative_stock,
            'below_minimum_stock', v_below_min_stock,
            'out_of_stock_records', v_out_of_stock,
            'total_stock_quantity', v_inventory_total_stock,
            'inventory_value_kes', v_inventory_value_kes,
            'approximate_inventory_value_usd', v_inventory_value_usd,
            'archived_column_available', v_has_archived,
            'stock_level_column_available', v_has_stock_level,
            'min_stock_column_available', v_has_min_stock,
            'price_column_available', v_has_price
        ),

        'dashboard', jsonb_build_object(
            'total_paid_sales_kes', v_dashboard_sales_kes,
            'total_paid_orders', v_dashboard_paid_orders,
            'carwash_jobs_total', v_carwash_jobs_total
        ),

        'row_level_security', v_rls_status,

        'schema_availability', jsonb_build_object(
            'orders', v_has_orders,
            'profiles', v_has_profiles,
            'inventory', v_has_inventory,
            'carwash_jobs', v_has_carwash_jobs,
            'orders_id', v_has_order_id,
            'orders_status', v_has_order_status,
            'orders_total', v_has_order_total,
            'orders_cashier_id', v_has_cashier_id,
            'orders_payment_method', v_has_payment_method,
            'profiles_role', v_has_profile_role
        ),

        'notes', jsonb_build_array(
            'Verification only: business records were not modified.',
            'USD values use an approximate reporting conversion of 150 KES per USD.',
            'RLS results indicate whether RLS is enabled, not whether individual policies are correct.',
            'Missing optional columns are reported rather than assumed.'
        )
    );

    -- Store report for output after the verification block.
    INSERT INTO pg_temp.final_verification_output(data)
    VALUES (v_report);

    -- Helpful execution notices.
    RAISE NOTICE '==============================================';
    RAISE NOTICE 'FINAL SYSTEM VERIFICATION COMPLETED';
    RAISE NOTICE '==============================================';
    RAISE NOTICE 'Total profiles: %', v_total_profiles;
    RAISE NOTICE 'Profiles with assigned units: %', v_profiles_with_units;
    RAISE NOTICE 'Profiles missing assigned units: %', v_profiles_missing_units;
    RAISE NOTICE 'Profiles matched to orders: %', v_profiles_matched_to_orders;
    RAISE NOTICE 'Total orders: %', v_total_orders;
    RAISE NOTICE 'Paid orders: %', v_total_paid_orders;
    RAISE NOTICE 'Orphaned orders: %', v_orphaned_orders;
    RAISE NOTICE 'Unassigned paid orders: %', v_unassigned_paid_orders;
    RAISE NOTICE 'Paid orders missing payment method: %', v_no_payment_method;
    RAISE NOTICE 'Negative stock records: %', v_negative_stock;
    RAISE NOTICE 'Below minimum stock records: %', v_below_min_stock;
    RAISE NOTICE 'Dashboard paid sales (KES): %', v_dashboard_sales_kes;
    RAISE NOTICE 'Verification status: %', v_verification_status;
    RAISE NOTICE '==============================================';

END;
$$;

-- ============================================================
-- 11. OUTPUT FINAL VERIFICATION REPORT
-- ============================================================

SELECT
    'final_verification_report' AS report_section,
    jsonb_pretty(data) AS verification_report
FROM pg_temp.final_verification_output;

COMMIT;

-- ============================================================
-- END OF FINAL SYSTEM VERIFICATION
-- ============================================================
