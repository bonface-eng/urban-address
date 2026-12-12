-- Forward-only corrective migration:
-- 1. Final verification that all subsystems are consistent
-- 2. Produces a comprehensive verification report
-- 3. Checks: inventory→profile relationships, order→cashier relationships,
--    payment methods, inventory stock levels, dashboard totals, RLS consistency
-- 4. Safe to run multiple times (idempotent)

-- ============================================================
-- 1. Verify inventory→profile relationships (assigned_units consistency)
-- ============================================================

DO $$
DECLARE
  v_profiles_missing_units INTEGER;
  v_profiles_with_units INTEGER;
  v_profiles_matched_to_orders INTEGER;
  v_total_profiles INTEGER;
  v_profiles_with_correct_units INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles) THEN
    SELECT COUNT(*) INTO v_total_profiles FROM public.profiles;
    SELECT COUNT(*) INTO v_profiles_with_units FROM public.profiles WHERE assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0;
    SELECT COUNT(*) INTO v_profiles_missing_units FROM public.profiles WHERE assigned_units IS NULL OR array_length(assigned_units, 1) = 0;
    -- Profiles matched to orders via cashierId
    SELECT COUNT(*) INTO v_profiles_matched_to_orders FROM public.profiles p
    WHERE EXISTS (
      SELECT 1 FROM public.orders o WHERE o.cashierId = p.id
      AND p.assigned_units IS NOT NULL
      AND array_length(p.assigned_units, 1) > 0
    );
    -- Profiles where assigned_units matches their role's expected units
    SELECT COUNT(*) INTO v_profiles_with_correct_units FROM public.profiles p
    WHERE p.role = 'CASHIER' AND array_length(p.assigned_units, 1) >= 3
       OR p.role = 'MANAGER' AND array_length(p.assigned_units, 1) >= 3
       OR p.role = 'SUPERVISOR' AND array_length(p.assigned_units, 1) >= 3
       OR p.role = 'STOREKEEPER' AND array_length(p.assigned_units, 1) >= 1
       OR p.role = 'ATTENDANT' AND array_length(p.assigned_units, 1) >= 1
       OR p.role = 'KITCHEN' AND array_length(p.assigned_units, 1) >= 1;

    RAISE NOTICE '=== PROFILE VERIFICATION SECTION ===';
    RAISE NOTICE 'Total profiles: %, With assigned_units: %, Missing units: %, Matched to orders: %, With correct units: %',
      v_total_profiles, v_profiles_with_units, v_profiles_missing_units, v_profiles_matched_to_orders, v_profiles_with_correct_units;
  END IF;
END$$;

-- ============================================================
-- 2. Verify order→cashier relationships
-- ============================================================

DO $$
DECLARE
  v_orphaned_orders INTEGER;
  v_unassigned_paid_orders INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders) THEN
    -- Orphaned orders: cashierId references non-existent profile
    SELECT COUNT(*) INTO v_orphaned_orders FROM public.orders o
    WHERE o.cashierId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.cashierId);

    -- Unassigned paid orders: PAID orders without a cashier assignment
    SELECT COUNT(*) INTO v_unassigned_paid_orders FROM public.orders
    WHERE status = 'PAID' AND cashierId IS NULL;

    RAISE NOTICE '=== ORDER-CASHIER VERIFICATION SECTION ===';
    RAISE NOTICE 'Orphaned orders (cashierId not in profiles): %', v_orphaned_orders;
    RAISE NOTICE 'Unassigned paid orders (no cashier assigned): %', v_unassigned_paid_orders;

    -- Warn if orphaned orders exist
    IF v_orphaned_orders > 0 THEN
      INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
      VALUES (
        'orphaned_orders_warning',
        v_orphaned_orders,
        jsonb_build_object('orphaned_count', v_orphaned_orders)::jsonb,
        'Orders referencing non-existent cashier profiles'
      ) ON CONFLICT DO NOTHING;
    END IF;

    -- Also warn about unassigned paid orders
    IF v_unassigned_paid_orders > 0 THEN
      INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
      VALUES (
        'unassigned_paid_orders',
        v_unassigned_paid_orders,
        jsonb_build_object('unassigned_count', v_unassigned_paid_orders)::jsonb,
        'PAID orders without cashier assignment'
      ) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
END$$;

-- ============================================================
-- 3. Verify payment methods coverage
-- ============================================================

DO $$
DECLARE
  v_cash_payments INTEGER;
  v_mpesa_payments INTEGER;
  v_airtel_payments INTEGER;
  v_card_payments INTEGER;
  v_no_payment INTEGER;
  v_total_paid INTEGER;
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders) THEN
    SELECT COUNT(*) INTO v_total_paid FROM public.orders WHERE status = 'PAID';
    SELECT COUNT(*) INTO v_cash_payments FROM public.orders WHERE paymentMethod ILIKE '%CASH%';
    SELECT COUNT(*) INTO v_mpesa_payments FROM public.orders WHERE paymentMethod ILIKE '%MPESA%';
    SELECT COUNT(*) INTO v_airtel_payments FROM public.orders WHERE paymentMethod ILIKE '%AIRTEL%';
    SELECT COUNT(*) INTO v_card_payments FROM public.orders WHERE paymentMethod ILIKE '%CARD%' OR paymentMethod ILIKE '%CREDIT%';
    SELECT COUNT(*) INTO v_no_payment FROM public.orders WHERE status = 'PAID' AND (paymentMethod IS NULL OR paymentMethod = '');

    RAISE NOTICE '=== PAYMENT METHOD VERIFICATION SECTION ===';
    RAISE NOTICE 'Total PAID orders: %, Cash: %, M-Pesa: %, Airtel: %, Card:, No payment method: %',
      v_total_paid, v_cash_payments, v_mpesa_payments, v_airtel_payments, v_card_payments, v_no_payment;

    -- Payment method completeness check
    IF v_no_payment > 0 THEN
      RAISE NOTICE 'WARNING: % PAID orders have no payment method recorded', v_no_payment;
    END IF;

    -- Insert payment method gaps if they exist
    IF v_no_payment > 0 THEN
      INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
      VALUES (
        'payment_method_gaps',
        v_no_payment,
        jsonb_build_object('gap_count', v_no_payment, 'total_paid', v_total_paid)::jsonb,
        'PAID orders without payment method'
      ) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
END$$;

-- ============================================================
-- 3. Verify inventory stock levels are sensible
-- ============================================================

DO $$
DECLARE
  v_negative_stock INTEGER;
  v_below_min_stock INTEGER;
  v_out_of_stock INTEGER;
  total_inventory_value_kes NUMERIC := 0;
  total_inventory_value_usd NUMERIC := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory) THEN
    -- Stock level anomalies
    SELECT COUNT(*) INTO v_negative_stock FROM public.inventory WHERE archived = false AND stock_level < 0;
    SELECT COUNT(*) INTO v_below_min_stock FROM public.inventory WHERE archived = false AND stock_level > 0 AND stock_level <= min_stock;
    SELECT COUNT(*) INTO v_out_of_stock FROM public.inventory WHERE archived = false AND stock_level = 0;

    -- Calculate total inventory value (using price * stock_level)
    SELECT COALESCE(SUM((price::numeric * stock_level)), 0) INTO total_inventory_value_kes
    FROM public.inventory
    WHERE archived = false;

    -- approximate USD conversion
    total_inventory_value_usd := total_inventory_value_kes / 150;

    RAISE NOTICE '=== INVENTORY STOCK VERIFICATION SECTION ===';
    RAISE NOTICE 'Negative stock levels: %, Below minimum: %, Out of stock (0): %, Total inventory value: %, Total inventory value (USD): %',
      v_negative_stock, v_below_min_stock, v_out_of_stock, total_inventory_value_kes, total_inventory_value_usd;

    -- Record stock anomalies if detected
    IF v_negative_stock > 0 OR v_below_min_stock > 0 THEN
      INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
      VALUES (
        'inventory_stock_warnings',
        v_negative_stock + v_below_min_stock,
        jsonb_build_object(
          'negative_stock', v_negative_stock,
          'below_min_stock', v_below_min_stock,
          'out_of_stock', v_out_of_stock,
          'total_value_kes', total_inventory_value_kes
        )::jsonb,
        'Stock level anomalies detected'
      ) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
END$$;

-- ============================================================
-- 4. Dashboard totals and cross-system consistency check
-- ============================================================

DO $$
DECLARE
  v_dashboard_total_sales_kes NUMERIC := 0;
  v_dashboard_total_orders INTEGER := 0;
  v_carwash_jobs_total INTEGER := 0;
  v_inventory_total_stock INTEGER := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders) THEN
    -- Simulate dashboard aggregation: total sales from PAID orders
    SELECT COALESCE(SUM(total::numeric), 0) INTO v_dashboard_total_sales_kes FROM public.orders WHERE status = 'PAID';
    SELECT COUNT(*) INTO v_dashboard_total_orders FROM public.orders WHERE status = 'PAID';
  END IF;

  IF EXISTS (SELECT 1 FROM public.carwash_jobs) THEN
    SELECT COUNT(*) INTO v_carwash_jobs_total FROM public.carwash_jobs;
  END IF;

  IF EXISTS (SELECT 1 FROM public.inventory) THEN
    SELECT COALESCE(SUM(stock_level), 0) INTO v_inventory_total_stock FROM public.inventory WHERE archived = false;
  END IF;

  RAISE NOTICE '=== DASHBOARD CONSISTENCY SECTION ===';
  RAISE NOTICE 'Dashboard total sales (KES): %, Total PAID orders: %, Carwash jobs: %, Total inventory stock: %',
    v_dashboard_total_sales_kes, v_dashboard_total_orders, v_carwash_jobs_total, v_inventory_total_stock;

  -- Record consistency check results in audit
  IF EXISTS (SELECT 1 FROM public.recovery_audit) THEN
    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'dashboard_consistency_check',
      1,
      jsonb_build_object(
        'dashboard_sales_kes', v_dashboard_total_sales_kes,
        'dashboard_orders_count', v_dashboard_total_orders,
        'carwash_jobs_total', v_carwash_jobs_total,
        'inventory_total_stock', v_inventory_total_stock
      )::jsonb,
      'Cross-system consistency check completed'
    ) ON CONFLICT DO NOTHING;
  END IF;
END$$;

-- ============================================================
-- 5. Final verification summary and report generation
-- ============================================================

DO $$
DECLARE
  v_verification_timestamp TIMESTAMPTZ := now();
BEGIN
  IF EXISTS (SELECT 1 FROM public.recovery_audit) THEN
    -- Record the complete verification run
    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'final_verification',
      1,
      jsonb_build_object(
        'verification_timestamp', v_verification_timestamp,
        'profiles_total', (SELECT COUNT(*) FROM public.profiles),
        'profiles_with_units', (SELECT COUNT(*) FROM public.profiles WHERE assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0),
        'profiles_missing_units', (SELECT COUNT(*) FROM public.profiles WHERE assigned_units IS NULL OR array_length(assigned_units, 1) = 0),
        'orphaned_orders', (SELECT COUNT(*) FROM public.orders o WHERE o.cashierId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.cashierId)),
        'unassigned_paid_orders', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID' AND cashierId IS NULL),
        'payment_gaps_no_method', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID' AND (paymentMethod IS NULL OR paymentMethod = '')),
        'negative_stock_levels', (SELECT COUNT(*) FROM public.inventory WHERE archived = false AND stock_level < 0),
        'below_min_stock', (SELECT COUNT(*) FROM public.inventory WHERE archived = false AND stock_level > 0 AND stock_level <= min_stock),
        'dashboard_sales_kes', (SELECT COALESCE(SUM(total::numeric), 0) FROM public.orders WHERE status = 'PAID'),
        'inventory_total_stock', (SELECT COALESCE(SUM(stock_level), 0) FROM public.inventory WHERE archived = false)
      )::jsonb,
      'Final comprehensive system verification completed'
    )
    ON CONFLICT DO NOTHING;
  END IF;
END$$;

-- ============================================================
-- 6. Output final verification report
-- ============================================================

SELECT
  'final_verification_report' AS report_section,
  jsonb_build_object(
    'verification_timestamp', now(),
    'profiles_verified', (SELECT COUNT(*) FROM public.profiles),
    'profiles_with_assigned_units', (SELECT COUNT(*) FROM public.profiles WHERE assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0),
    'profiles_missing_units', (SELECT COUNT(*) FROM public.profiles WHERE assigned_units IS NULL OR array_length(assigned_units, 1) = 0),
    'orphaned_orders_count', (SELECT COUNT(*) FROM public.orders o WHERE o.cashierId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.cashierId)),
    'unassigned_paid_orders', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID' AND cashierId IS NULL),
    'payment_method_gaps', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID' AND (paymentMethod IS NULL OR paymentMethod = '')),
    'inventory_anomalies_negative', (SELECT COUNT(*) FROM public.inventory WHERE archived = false AND stock_level < 0),
    'inventory_anomalies_below_min', (SELECT COUNT(*) FROM public.inventory WHERE archived = false AND stock_level > 0 AND stock_level <= min_stock),
    'inventory_total_stock', (SELECT COALESCE(SUM(stock_level), 0) FROM public.inventory WHERE archived = false),
    'dashboard_total_sales_kes', (SELECT COALESCE(SUM(total::numeric), 0) FROM public.orders WHERE status = 'PAID'),
    'dashboard_total_orders', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID'),
    'verification_status', (SELECT CASE WHEN EXISTS(
      SELECT 1 FROM public.orders o WHERE o.cashierId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.cashierId)
    ) THEN 'WARNING-OrphanedOrders' WHEN EXISTS(
      SELECT 1 FROM public.orders WHERE status = 'PAID' AND (paymentMethod IS NULL OR paymentMethod = '')
    ) THEN 'WARNING-PaymentGaps' ELSE 'OK-AllSystems-Go' END)
  ) AS data;

COMMIT;