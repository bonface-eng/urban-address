-- Forward-only corrective migration:
-- 1. Reconciles sales, inventory, staff, and payment records
-- 2. Identifies gaps, duplicates, and conflicts
-- 3. Generates comprehensive reconciliation report
-- 4. Safe to run multiple times (idempotent)

-- ============================================================
-- 1. Initialize reconciliation tracking table
-- ============================================================

CREATE TABLE IF NOT EXISTS public.reconciliation_run (
  id BIGSERIAL PRIMARY KEY,
  run_at TIMESTAMPTZ DEFAULT now(),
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
  payment_breakdown JSONB DEFAULT '{}'::jsonb,
  notes TEXT DEFAULT ''
);

-- ============================================================
-- 2. Run reconciliation: compute stats and record them
-- ============================================================

DO $$
DECLARE
  v_total_orders INTEGER;
  v_paid_orders INTEGER;
  v_unpaid_orders INTEGER;
  v_total_revenue_kes NUMERIC;
  v_total_revenue_usd NUMERIC;
  v_inventory_sync_issues INTEGER;
  v_staff_assignment_issues INTEGER;
  v_payment_gaps TEXT[] := '{}'::TEXT[];
  v_payment_breakdown JSONB := '{}'::jsonb;
  v_notes TEXT;
  v_cash_total NUMERIC := 0;
  v_mpesa_total NUMERIC := 0;
  v_airtel_total NUMERIC := 0;
  v_card_total NUMERIC := 0;
  v_other_total NUMERIC := 0;
BEGIN
  -- Order counts
  IF EXISTS (SELECT 1 FROM public.orders) THEN
    SELECT COUNT(*) INTO v_total_orders FROM public.orders;
    SELECT COUNT(*) INTO v_paid_orders FROM public.orders WHERE status = 'PAID';
    SELECT COUNT(*) INTO v_unpaid_orders FROM public.orders WHERE status != 'PAID';

    -- Revenue in KES
    SELECT COALESCE(SUM(total::numeric), 0) INTO v_total_revenue_kes FROM public.orders WHERE status = 'PAID';

    -- Revenue in USD (approximate conversion for reporting, 150 KES/USD)
    SELECT COALESCE(SUM(total::numeric / 150), 0) INTO v_total_revenue_usd FROM public.orders WHERE status = 'PAID';

    -- Inventory sync issues: orders marked inventorySynced = false but status = PAID
    IF EXISTS (SELECT 1 FROM public.orders) THEN
      SELECT COUNT(*) INTO v_inventory_sync_issues
      FROM public.orders
      WHERE inventory_synced = false AND status = 'PAID';
    END IF;

    -- Staff assignment issues: profiles with missing assigned_units for their role
    IF EXISTS (SELECT 1 FROM public.profiles) THEN
      SELECT COUNT(*) INTO v_staff_assignment_issues
      FROM public.profiles
      WHERE role != 'CLIENT'
        AND (assigned_units IS NULL OR array_length(assigned_units, 1) = 0);
    END IF;

    -- Payment gaps: orders with no corresponding payment method record
    IF EXISTS (SELECT 1 FROM public.orders WHERE status = 'PAID') THEN
      SELECT array_agg(DISTINCT o.id::TEXT) INTO v_payment_gaps
      FROM public.orders o
      WHERE o.status = 'PAID'
        AND (o.paymentMethod IS NULL OR o.paymentMethod = '')
      LIMIT 100;
    END IF;

    -- Payment method breakdown analysis
    BEGIN
      SELECT INTO v_payment_breakdown
        jsonb_build_object(
          'cash', COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%CASH%' THEN total::numeric ELSE 0 END), 0),
          'mpesa', COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%MPESA%' THEN total::numeric ELSE 0 END), 0),
          'airtel', COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%AIRTEL%' THEN total::numeric ELSE 0 END), 0),
          'card', COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%CARD%' THEN total::numeric ELSE 0 END), 0),
          'other', COALESCE(SUM(CASE WHEN paymentMethod NOT ILIKE '%CASH%' AND paymentMethod NOT ILIKE '%MPESA%' AND paymentMethod NOT ILIKE '%AIRTEL%' AND paymentMethod NOT ILIKE '%CARD%' THEN total::numeric ELSE 0 END), 0)
        )
      FROM public.orders
      WHERE status = 'PAID';
    EXCEPTION WHEN OTHERS THEN
      v_payment_breakdown := '{}'::jsonb;
    END;

    -- Build notes with key findings
    v_notes := 'Reconciliation run - total: ' || v_total_orders || ', paid: ' || v_paid_orders || ', unpaid: ' || v_unpaid_orders ||
               ', revenue: ' || v_total_revenue_kes || ' KES, inventory issues: ' || v_inventory_sync_issues ||
               ', staff gaps: ' || v_staff_assignment_issues;

    -- Record reconciliation run
    INSERT INTO public.reconciliation_run (
      total_orders, paid_orders, unpaid_orders,
      total_revenue_kes, total_revenue_usd, inventory_sync_issues,
      staff_assignment_issues, payment_gaps, payment_breakdown, notes
    )
    VALUES (
      v_total_orders, v_paid_orders, v_unpaid_orders,
      v_total_revenue_kes, v_total_revenue_usd, v_inventory_sync_issues,
      v_staff_assignment_issues, v_payment_gaps, v_payment_breakdown, v_notes
    );

    -- Also record in audit table
    INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
    VALUES (
      'reconciliation_report',
      1,
      jsonb_build_object(
        'total_orders', v_total_orders,
        'paid_orders', v_paid_orders,
        'unpaid_orders', v_unpaid_orders,
        'total_revenue_kes', v_total_revenue_kes,
        'inventory_sync_issues', v_inventory_sync_issues,
        'staff_assignment_issues', v_staff_assignment_issues,
        'payment_breakdown', v_payment_breakdown
      )::jsonb,
      'Reconciliation summary generated with detailed breakdown'
    )
    ON CONFLICT (batch_id, source_table) DO NOTHING;
  END IF;
END$$;

-- ============================================================
-- 2. Output reconciliation summary for admin
-- ============================================================

SELECT
  'reconciliation_summary' AS report_section,
  (
    SELECT jsonb_build_object(
      'total_orders', total_orders,
      'paid_orders', paid_orders,
      'unpaid_orders', unpaid_orders,
      'total_revenue_kes', total_revenue_kes,
      'total_revenue_usd', total_revenue_usd,
      'inventory_sync_issues', inventory_sync_issues,
      'staff_assignment_issues', staff_assignment_issues,
      'payment_breakdown', payment_breakdown
    )
    FROM public.reconciliation_run
    ORDER BY run_at DESC
    LIMIT 1
  ) AS data;

-- ============================================================
-- 3. Detailed gap analysis for admin review
-- ============================================================

SELECT
  'detailed_gap_analysis' AS report_section,
  jsonb_build_object(
    'unpaid_orders_total', (SELECT COUNT(*) FROM public.orders WHERE status != 'PAID'),
    'unpaid_orders_revenue', (SELECT COALESCE(SUM(total::numeric), 0) FROM public.orders WHERE status != 'PAID'),
    'inventory_unsynced_paid', (SELECT COUNT(*) FROM public.orders WHERE inventory_synced = false AND status = 'PAID'),
    'orphaned_cashier_refs', (SELECT COUNT(*) FROM public.orders o WHERE o.cashierId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.cashierId)),
    'profiles_missing_units', (SELECT COUNT(*) FROM public.profiles WHERE role != 'CLIENT' AND (assigned_units IS NULL OR array_length(assigned_units, 1) = 0)),
    'orders_no_payment_method', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID' AND (paymentMethod IS NULL OR paymentMethod = '')),
    'payment_breakdown', (SELECT COALESCE(
      jsonb_build_object(
        'cash', (SELECT COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%CASH%' THEN total::numeric ELSE 0 END), 0) FROM public.orders WHERE status = 'PAID'),
        'mpesa', (SELECT COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%MPESA%' THEN total::numeric ELSE 0 END), 0) FROM public.orders WHERE status = 'PAID'),
        'airtel', (SELECT COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%AIRTEL%' THEN total::numeric ELSE 0 END), 0) FROM public.orders WHERE status = 'PAID'),
        'card', (SELECT COALESCE(SUM(CASE WHEN paymentMethod ILIKE '%CARD%' THEN total::numeric ELSE 0 END), 0) FROM public.orders WHERE status = 'PAID')
      ), '{}'::jsonb
    ) FROM public.orders WHERE status = 'PAID')
  ) AS data;

-- ============================================================
-- 4. Per-table row counts for verification
-- ============================================================

SELECT
  'row_counts' AS report_section,
  jsonb_build_object(
    'orders', (SELECT COUNT(*) FROM public.orders),
    'orders_paid', (SELECT COUNT(*) FROM public.orders WHERE status = 'PAID'),
    'orders_unpaid', (SELECT COUNT(*) FROM public.orders WHERE status != 'PAID'),
    'inventory_active', (SELECT COUNT(*) FROM public.inventory WHERE archived = false),
    'profiles_total', (SELECT COUNT(*) FROM public.profiles),
    'profiles_active', (SELECT COUNT(*) FROM public.profiles WHERE status = 'active'),
    'carwash_jobs', (SELECT COUNT(*) FROM public.carwash_jobs),
    'carwash_commission_ledger', (SELECT COUNT(*) FROM public.carwash_commission_ledger),
    'reconciliation_runs', (SELECT COUNT(*) FROM public.reconciliation_run)
  ) AS data;

COMMIT;