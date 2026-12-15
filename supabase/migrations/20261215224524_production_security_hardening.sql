-- Production security hardening.
-- Keep application helper RPCs available only to signed-in users, remove
-- direct API execution from trigger/event-trigger functions, and reserve the
-- one-off inventory restore routine for the server-side service role.
-- This migration intentionally does not alter business data or table contents.

DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid,
           p.oid::regprocedure::text AS signature,
           p.proname,
           p.prorettype::regtype::text AS return_type
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef = true
  LOOP
    IF fn.proname = 'restore_store_inventory_20261206' THEN
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
        fn.signature
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO service_role',
        fn.signature
      );
    ELSIF fn.return_type IN ('trigger', 'event_trigger') THEN
      -- Trigger functions are invoked by PostgreSQL triggers, not as client RPCs.
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
        fn.signature
      );
    ELSE
      -- Preserve existing signed-in application helper behavior while removing
      -- unauthenticated access and the implicit PUBLIC grant.
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',
        fn.signature
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO authenticated',
        fn.signature
      );
    END IF;
  END LOOP;
END
$$;

-- Pin search_path for the six remaining functions flagged by the advisor.
-- auth is included only where the function intentionally calls auth.uid()/auth.jwt().
ALTER FUNCTION public.ensure_firebase_id() SET search_path = pg_catalog;
ALTER FUNCTION public.is_blocked_profile(public.profiles) SET search_path = pg_catalog;
ALTER FUNCTION public.is_full_auth() SET search_path = pg_catalog, auth;
ALTER FUNCTION public.is_signed_in() SET search_path = pg_catalog, auth;
ALTER FUNCTION public.normalize_app_role(text) SET search_path = pg_catalog;
ALTER FUNCTION public.set_updated_at() SET search_path = pg_catalog;

-- Explicitly assert that the one-off restore routine cannot be called by
-- ordinary signed-in or anonymous API clients.
REVOKE EXECUTE ON FUNCTION public.restore_store_inventory_20261206()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_store_inventory_20261206()
  TO service_role;
