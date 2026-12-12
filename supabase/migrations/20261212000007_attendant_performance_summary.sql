-- Forward-only corrective migration:
-- 1. Creates attendant_performance_summary view for aggregating attendant commissions
-- 2. Safe to run multiple times (idempotent) — uses CREATE OR REPLACE VIEW
-- 3. Based on carwash_commission_ledger data

-- ============================================================
-- 1. Create attendant_performance_summary view
-- ============================================================

CREATE OR REPLACE VIEW public.attendant_performance_summary AS
SELECT
  attendant_id,
  attendant_name,
  COUNT(DISTINCT ticket_id) AS job_count,
  SUM(commission_amount) AS total_commission,
  AVG(commission_amount) AS average_commission,
  MAX(created_at) AS last_earned_at,
  COUNT(DISTINCT event_key) AS entry_types_count
FROM public.carwash_commission_ledger
WHERE status = 'POSTED'
  AND attendant_id IS NOT NULL
  AND attendant_id != 'Unassigned'
GROUP BY attendant_id, attendant_name
ORDER BY total_commission DESC;

-- Also create a view for all entries (including PENDING_REVIEW)
CREATE OR REPLACE VIEW public.attendant_performance_all AS
SELECT
  attendant_id,
  attendant_name,
  COUNT(*) AS total_entries,
  SUM(CASE WHEN status = 'POSTED' THEN commission_amount ELSE 0 END) AS posted_commission,
  SUM(CASE WHEN status = 'PENDING_REVIEW' THEN commission_amount ELSE 0 END) AS pending_commission,
  SUM(commission_amount) AS total_commission,
  AVG(commission_amount) FILTER (WHERE status = 'POSTED') AS average_posted_commission,
  COUNT(DISTINCT ticket_id) AS job_count,
  MAX(created_at) AS last_earned_at
FROM public.carwash_commission_ledger
GROUP BY attendant_id, attendant_name
ORDER BY total_commission DESC;

-- Add index for performance if not exists
DO $$
BEGIN
  -- Index for attendant_id lookups (may already exist from migration 20261210000028)
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_attendant_performance_attendant_id') THEN
    CREATE INDEX idx_attendant_performance_attendant_id
      ON public.attendant_performance_summary (attendant_id);
  END IF;
END$$;

-- Grant access to authenticated users
GRANT SELECT ON public.attendant_performance_summary TO authenticated;
GRANT SELECT ON public.attendant_performance_all TO authenticated;

RAISE NOTICE 'attendant_performance_summary view created successfully';
RAISE NOTICE 'attendant_performance_all view created successfully';