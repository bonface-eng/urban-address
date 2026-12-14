-- Feature access table grants (fix 403 for authenticated reads).
-- ADDITIVE / IDEMPOTENT / SAFE. No data changes. No RLS weakening.
-- NOT EXECUTED by the assistant. Run on a backup-protected DB.
--
-- Why: 20261214190000_feature_access.sql created feature_access_defaults/_overrides
-- and RLS policies but omitted table GRANTs. PostgREST uses the authenticated
-- role; missing GRANTs cause "permission denied for table" (HTTP 403) even when
-- RLS policies would allow the row. This migration grants the minimum required
-- privileges; RLS remains the row-level authority.
--
-- ROLLBACK (manual, only if needed):
--   REVOKE ALL ON TABLE public.feature_access_defaults FROM authenticated;
--   REVOKE ALL ON TABLE public.feature_access_overrides FROM authenticated;

BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'feature_access_defaults'
  ) THEN
    -- Authenticated users may read defaults; writes are restricted by RLS
    -- (feature_access_defaults_write_admin requires is_full_admin()).
    EXECUTE 'GRANT SELECT ON TABLE public.feature_access_defaults TO authenticated';
    EXECUTE 'GRANT INSERT, UPDATE, DELETE ON TABLE public.feature_access_defaults TO authenticated';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'feature_access_overrides'
  ) THEN
    -- Users may read their own override row (RLS limits to self/admin);
    -- writes are restricted by RLS (admin-only).
    EXECUTE 'GRANT SELECT ON TABLE public.feature_access_overrides TO authenticated';
    EXECUTE 'GRANT INSERT, UPDATE, DELETE ON TABLE public.feature_access_overrides TO authenticated';
  END IF;
END $$;

COMMIT;

-- VERIFY (read-only, run as an authenticated user / via PostgREST):
-- SELECT role, feature_key, level FROM public.feature_access_defaults LIMIT 5;
-- SELECT feature_key, level FROM public.feature_access_overrides WHERE user_id = auth.uid();
-- SELECT grantee, privilege_type FROM information_schema.role_table_grants
--  WHERE table_schema='public' AND table_name IN ('feature_access_defaults','feature_access_overrides')
--  ORDER BY table_name, grantee, privilege_type;
