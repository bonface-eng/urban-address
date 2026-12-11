-- READ ONLY: review historical Car Wash commission gaps before any backfill.
-- This script performs read-only checks only. Do not infer old service rates
-- from today's catalog when historical policy evidence is absent.

-- Preflight guard: fail immediately with a clear instruction if migration 20261210000028
-- has not been applied yet (avoids cryptic ERROR 42703: column "commission_verified").
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'carwash_jobs'
      AND column_name = 'commission_verified'
  ) THEN
    RAISE EXCEPTION 'Missing public.carwash_jobs.commission_verified. Run supabase/migrations/20261210000028_restore_paid_carwash_commissions.sql (and 20261211000031_reconcile_inventory_dedup_and_guards.sql) before running this read-only audit.';
  END IF;
END $$;

-- 1. Paid transactions with no linked job, duplicate jobs, or no attendant.
WITH jobs_by_order AS (
  SELECT order_id, count(*) AS job_count,
         string_agg(id, ', ' ORDER BY created_at, id) AS job_ids,
         bool_and(commission_verified) AS all_jobs_verified
  FROM public.carwash_jobs
  WHERE order_id IS NOT NULL
  GROUP BY order_id
)
SELECT o.id AS order_id, o.timestamp_ms, o.total, o.attendant_id, o.attendant_name,
       COALESCE(j.job_count, 0) AS linked_job_count, j.job_ids,
       COALESCE(j.all_jobs_verified, false) AS all_jobs_verified,
       p.role AS assigned_profile_role,
       CASE
         WHEN COALESCE(j.job_count, 0) = 0 THEN 'MISSING_JOB'
         WHEN j.job_count > 1 THEN 'DUPLICATE_JOBS'
         WHEN COALESCE(NULLIF(o.attendant_id, ''), 'Unassigned') = 'Unassigned'
           THEN 'UNASSIGNED_ATTENDANT'
         WHEN p.role IS DISTINCT FROM 'ATTENDANT' THEN 'INVALID_ATTENDANT'
         ELSE 'REVIEW'
       END AS review_reason
FROM public.orders o
LEFT JOIN jobs_by_order j ON j.order_id = o.id
LEFT JOIN public.profiles p ON (p.uid = o.attendant_id OR p.id::text = o.attendant_id)
WHERE upper(COALESCE(o.type, '')) = 'CARWASH'
  AND (upper(COALESCE(o.status, '')) = 'PAID'
       OR upper(COALESCE(o.payment_status, '')) = 'PAID')
  AND upper(COALESCE(o.status, '')) NOT IN ('REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED')
  AND upper(COALESCE(o.payment_status, '')) NOT IN ('REFUNDED', 'FAILED')
ORDER BY o.timestamp_ms, o.id;

-- 2. Paid Car Wash lines whose catalog identity/rate cannot be confirmed now.
-- Current catalog values are only a diagnostic clue, not historical proof.
SELECT o.id AS order_id, o.timestamp_ms, line ->> 'productId' AS product_id,
       line ->> 'name' AS item_name, line ->> 'price' AS line_price,
       svc.commission AS service_catalog_rate,
       inv.commission AS inventory_catalog_rate
FROM public.orders o
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END
) AS item(line)
LEFT JOIN public.carwash_services svc ON svc.id = line ->> 'productId' AND svc.is_active = true
LEFT JOIN public.inventory inv ON inv.id = line ->> 'productId' AND inv.unit = 'CARWASH' AND inv.archived = false
WHERE upper(COALESCE(o.type, '')) = 'CARWASH'
  AND (upper(COALESCE(o.status, '')) = 'PAID'
       OR upper(COALESCE(o.payment_status, '')) = 'PAID')
  AND upper(COALESCE(o.status, '')) NOT IN ('REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED')
  AND upper(COALESCE(o.payment_status, '')) NOT IN ('REFUNDED', 'FAILED')
  AND COALESCE(svc.commission, inv.commission) IS NULL
ORDER BY o.timestamp_ms, o.id;

-- 3. Jobs with earnings recorded against orders that are not currently paid.
SELECT j.id AS job_id, j.order_id, j.attendant_id, j.status AS job_status,
       j.commission, j.commission_verified, o.status AS order_status, o.payment_status
FROM public.carwash_jobs j
LEFT JOIN public.orders o ON o.id = j.order_id
WHERE j.commission > 0
  AND (NOT j.commission_verified OR o.id IS NULL
       OR upper(COALESCE(o.status, '')) IN ('REFUNDED', 'PARTIALLY_REFUNDED', 'CANCELLED')
       OR upper(COALESCE(o.payment_status, '')) IN ('REFUNDED', 'FAILED')
       OR NOT (
    upper(COALESCE(o.status, '')) = 'PAID'
    OR upper(COALESCE(o.payment_status, '')) = 'PAID'
  ))
ORDER BY j.timestamp_ms, j.id;
