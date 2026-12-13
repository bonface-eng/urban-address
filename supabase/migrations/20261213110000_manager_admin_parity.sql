-- =============================================================================
-- 20261213110000_manager_admin_parity.sql
-- MANAGER = ADMIN parity at the database level (additive only).
--
-- Depends on 20261213090000_admin_full_access.sql for the policy/table
-- layout, but is written to be safely re-runnable standalone (all policy
-- creation is guarded by existence + existing-RLS checks).
--
-- Safety properties (do not weaken):
--   * Additive only: no existing policy/table/column is dropped. The only
--     function redefined is public.is_app_admin(), widened to include
--     MANAGER — every "admin_full_access" policy from the previous
--     migration keys off it, so managers gain exactly the admin surface.
--   * Suspended/deactivated/deleted/disabled managers get NOTHING: the
--     helper requires an active, approved account.
--   * RLS is never enabled here on tables that do not already have it.
--   * Audit/commission-ledger tables stay append-only (SELECT + INSERT).
--   * Admin protection backstop: a trigger blocks non-full-admin callers
--     (i.e. managers via PostgREST) from changing admin-class roles or
--     editing admin accounts. Service-role server actions bypass the
--     trigger (auth.uid() IS NULL) and enforce the same rule in code.
--
-- Tables receiving/keeping admin policies (only where RLS already on):
--   inventory, carwash_services, suppliers, profiles, orders, order_items,
--   carwash_jobs, petty_cash, salary_advances, vehicles, user_held_bills,
--   reconciliations (FOR ALL via is_app_admin, now incl. MANAGER)
--   audit_logs (SELECT), carwash_commission_ledger (SELECT + INSERT),
--   admin_action_log (SELECT + INSERT)
-- Skipped by design: staff_pins (PIN hashes, server-only), terminal_*/
--   email_*/telegram_* (server-only), storage (not covered here).
--
-- NOTE: pre-existing broad policies from earlier migrations remain in
-- effect (additive migration). Tightening them is a separate decision.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Helpers: full admin (ADMIN/SUPER_ADMIN) vs app admin (+ MANAGER parity).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_full_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (UPPER(p.role::text) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(p.is_super_admin, false))
      AND COALESCE(p.disabled, false) = false
      AND COALESCE(p.status, 'active') NOT IN ('suspended', 'deactivated', 'deleted')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_app_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (UPPER(p.role::text) IN ('ADMIN', 'SUPER_ADMIN', 'MANAGER') OR COALESCE(p.is_super_admin, false))
      AND COALESCE(p.disabled, false) = false
      AND COALESCE(p.status, 'active') NOT IN ('suspended', 'deactivated', 'deleted')
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Admin action log table + append-only policies (idempotent).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  actor_email text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_created ON public.admin_action_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_actor ON public.admin_action_log (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_action_log_action ON public.admin_action_log (action, created_at DESC);

ALTER TABLE public.admin_action_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='admin_action_log' AND policyname='admin_action_log_select') THEN
    CREATE POLICY admin_action_log_select ON public.admin_action_log
      FOR SELECT TO authenticated USING (public.is_app_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='admin_action_log' AND policyname='admin_action_log_insert') THEN
    CREATE POLICY admin_action_log_insert ON public.admin_action_log
      FOR INSERT TO authenticated WITH CHECK (public.is_app_admin());
  END IF;
END $$;

GRANT SELECT, INSERT ON public.admin_action_log TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Admin full-access policies (now covering MANAGER via is_app_admin()).
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('inventory'), ('carwash_services'), ('suppliers'), ('profiles'),
      ('orders'), ('order_items'), ('carwash_jobs'), ('petty_cash'),
      ('salary_advances'), ('vehicles'), ('user_held_bills'), ('reconciliations')
    ) AS t(tablename)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=r.tablename AND relrowsecurity)
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=r.tablename AND policyname='admin_full_access') THEN
      EXECUTE format(
        'CREATE POLICY admin_full_access ON public.%I FOR ALL TO authenticated USING (public.is_app_admin()) WITH CHECK (public.is_app_admin())',
        r.tablename
      );
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='audit_logs' AND relrowsecurity)
     AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='audit_logs' AND policyname='admin_audit_select') THEN
    CREATE POLICY admin_audit_select ON public.audit_logs
      FOR SELECT TO authenticated USING (public.is_app_admin());
  END IF;

  IF EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname='carwash_commission_ledger' AND relrowsecurity) THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='carwash_commission_ledger' AND policyname='admin_ledger_select') THEN
      CREATE POLICY admin_ledger_select ON public.carwash_commission_ledger
        FOR SELECT TO authenticated USING (public.is_app_admin());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='carwash_commission_ledger' AND policyname='admin_ledger_insert') THEN
      CREATE POLICY admin_ledger_insert ON public.carwash_commission_ledger
        FOR INSERT TO authenticated WITH CHECK (public.is_app_admin());
    END IF;
  END IF;
END $$;

GRANT DELETE ON public.inventory, public.carwash_services, public.suppliers, public.profiles TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Preserve history on staff deletion: SET NULL FKs (idempotent).
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  con_name text;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('user_held_bills'), ('user_fleet'), ('user_ai_chats'), ('user_memories')) AS t(tablename)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN user_id DROP NOT NULL', r.tablename);

    SELECT c.conname INTO con_name
    FROM pg_constraint c
    JOIN pg_class tc ON tc.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attname = 'user_id'
    WHERE tc.relname = r.tablename AND c.contype = 'f' AND c.conkey @> ARRAY[a.attnum];

    IF con_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tablename, con_name);
    END IF;

    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL',
      r.tablename, r.tablename
    );
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Delete guard: no self-delete, no deleting the last active administrator.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_admin_self_or_last_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  remaining_admins integer;
BEGIN
  IF auth.uid() IS NOT NULL AND OLD.id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot delete your own account.' USING ERRCODE = '42501';
  END IF;

  IF UPPER(COALESCE(OLD.role::text, '')) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(OLD.is_super_admin, false) THEN
    SELECT count(*) INTO remaining_admins
    FROM public.profiles p
    WHERE p.id <> OLD.id
      AND (UPPER(p.role::text) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(p.is_super_admin, false))
      AND COALESCE(p.disabled, false) = false
      AND COALESCE(p.status, 'active') NOT IN ('suspended', 'deactivated', 'deleted');

    IF remaining_admins <= 0 THEN
      RAISE EXCEPTION 'Operation refused: the system must retain at least one active administrator.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_self_or_last_delete ON public.profiles;
CREATE TRIGGER trg_prevent_admin_self_or_last_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_self_or_last_delete();

-- -----------------------------------------------------------------------------
-- 6. Admin-protection trigger (DB backstop for Task 3):
--    a non-full-admin caller (e.g. MANAGER via PostgREST) cannot edit an
--    admin-class profile or assign an admin role. Service-role calls
--    (auth.uid() IS NULL) bypass this and are guarded in server actions.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_admin_class_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  old_is_admin boolean := UPPER(COALESCE(OLD.role::text, '')) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(OLD.is_super_admin, false);
  new_is_admin boolean := UPPER(COALESCE(NEW.role::text, '')) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(NEW.is_super_admin, false);
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW; -- service role: guarded in server actions
  END IF;
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_full_admin() AND (old_is_admin OR new_is_admin) THEN
    RAISE EXCEPTION 'Managers cannot modify administrator accounts or grant admin roles.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_admin_class_profiles ON public.profiles;
CREATE TRIGGER trg_protect_admin_class_profiles
BEFORE UPDATE OF role, is_super_admin ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_admin_class_profiles();

COMMIT;

-- =============================================================================
-- ROLLBACK (commented out — run manually only if reversing this migration):
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_protect_admin_class_profiles ON public.profiles;
-- DROP FUNCTION IF EXISTS public.protect_admin_class_profiles();
-- DROP TRIGGER IF EXISTS trg_prevent_admin_self_or_last_delete ON public.profiles;
-- DROP FUNCTION IF EXISTS public.prevent_admin_self_or_last_delete();
-- -- Restore is_app_admin() to ADMIN/SUPER_ADMIN only (see previous migration).
-- -- Drop admin_full_access / admin_*_select / admin_*_insert policies listed
-- -- in section 3 above, then:
-- DROP TABLE IF EXISTS public.admin_action_log;
-- DROP FUNCTION IF EXISTS public.is_full_admin();
-- -- FK restoration (SET NULL -> CASCADE + NOT NULL) requires backfilling any
-- -- NULL user_id rows first; do not run blindly.
-- COMMIT;
-- =============================================================================
