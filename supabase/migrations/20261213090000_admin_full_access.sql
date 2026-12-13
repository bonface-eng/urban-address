-- =============================================================================
-- 20261213090000_admin_full_access.sql
-- Admin full-control policies (additive only).
--
-- Safety properties (do not weaken):
--   * Additive only: no existing policy, table, column or function is dropped
--     or altered in a destructive way. New permissive "admin_full_access"
--     policies are ADDED alongside existing ones (Postgres ORs permissive
--     policies, so non-admin behaviour is unchanged).
--   * RLS is never enabled here on tables that do not already have it.
--     Policies are created only where pg_class.relrowsecurity is already true.
--   * Ledger/audit tables stay append-only for admins: SELECT + INSERT
--     policies only (no UPDATE/DELETE policy). The service role used by the
--     API routes bypasses RLS as before.
--   * Delete guard: the profiles delete trigger blocks self-deletion and
--     deletion of the last remaining active administrator.
--   * History preservation: the four CASCADE foreign keys to profiles are
--     converted to ON DELETE SET NULL with a nullable user_id, so deleting
--     a staff profile keeps held bills, fleet/loyalty, chats and memories
--     (their text snapshots — cashier_uid/owner_uid, names — remain).
--
-- Tables receiving an "admin_full_access" FOR ALL policy (only when RLS is
-- already enabled on the table):
--   inventory, carwash_services, suppliers, profiles, orders, order_items,
--   carwash_jobs, petty_cash, salary_advances, vehicles, user_held_bills,
--   reconciliations
-- Tables receiving SELECT-only admin policies:
--   audit_logs, carwash_commission_ledger (SELECT + INSERT: append-only)
-- New table: admin_action_log (SELECT + INSERT for admins; RLS enabled).
-- Skipped (by design): staff_pins (PIN hashes — server-only access),
--   terminal_*/email_*/telegram_* (server-only tables, RLS on with no
--   client policies), storage buckets (not covered here).
--
-- NOTE: some pre-existing broad policies (e.g. inventory_update for any
-- staff) remain in effect because this migration is additive. Tightening
-- those is a separate, deliberate change.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. App-admin helper: ADMIN / SUPER_ADMIN only, verified from profiles.
--    (Distinct from legacy is_admin(), which also covers MANAGER/SUPERVISOR
--    in some migration versions — this helper never widens non-admin roles.)
-- -----------------------------------------------------------------------------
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
      AND (UPPER(p.role::text) IN ('ADMIN', 'SUPER_ADMIN') OR COALESCE(p.is_super_admin, false))
      AND COALESCE(p.disabled, false) = false
      AND COALESCE(p.status, 'active') NOT IN ('suspended', 'deactivated', 'deleted')
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Admin action log (append-only trace for destructive admin actions).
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
-- 3. Admin full-access policies on existing RLS-enabled operational tables.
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

-- Audit + commission ledger: admins may read (and append) but never modify
-- or delete through the API — append-only.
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

-- Table-level privileges the new policies need (RLS remains the gate).
GRANT DELETE ON public.inventory, public.carwash_services, public.suppliers, public.profiles TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Preserve history when a staff profile is deleted:
--    user_id becomes nullable and the FK becomes ON DELETE SET NULL.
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
-- 5. Delete guard: cannot delete yourself or the last active administrator.
--    (Service-role deletes have auth.uid() = NULL; the API layer enforces
--    the same rules again before calling the service client.)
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

COMMIT;

-- =============================================================================
-- ROLLBACK (commented out — run manually only if reversing this migration):
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_prevent_admin_self_or_last_delete ON public.profiles;
-- DROP FUNCTION IF EXISTS public.prevent_admin_self_or_last_delete();
-- -- Restore CASCADE FKs and NOT NULL (WARNING: fails if any user_id IS NULL
-- -- rows exist from post-migration deletions; backfill those first).
-- -- ALTER TABLE public.user_held_bills ALTER COLUMN user_id SET NOT NULL; -- etc.
-- -- DROP CONSTRAINT ..._user_id_fkey; ADD ... REFERENCES profiles(id) ON DELETE CASCADE;
-- DROP POLICY IF EXISTS admin_full_access ON public.inventory;
-- DROP POLICY IF EXISTS admin_full_access ON public.carwash_services;
-- DROP POLICY IF EXISTS admin_full_access ON public.suppliers;
-- DROP POLICY IF EXISTS admin_full_access ON public.profiles;
-- DROP POLICY IF EXISTS admin_full_access ON public.orders;
-- DROP POLICY IF EXISTS admin_full_access ON public.order_items;
-- DROP POLICY IF EXISTS admin_full_access ON public.carwash_jobs;
-- DROP POLICY IF EXISTS admin_full_access ON public.petty_cash;
-- DROP POLICY IF EXISTS admin_full_access ON public.salary_advances;
-- DROP POLICY IF EXISTS admin_full_access ON public.vehicles;
-- DROP POLICY IF EXISTS admin_full_access ON public.user_held_bills;
-- DROP POLICY IF EXISTS admin_full_access ON public.reconciliations;
-- DROP POLICY IF EXISTS admin_audit_select ON public.audit_logs;
-- DROP POLICY IF EXISTS admin_ledger_select ON public.carwash_commission_ledger;
-- DROP POLICY IF EXISTS admin_ledger_insert ON public.carwash_commission_ledger;
-- DROP POLICY IF EXISTS admin_action_log_select ON public.admin_action_log;
-- DROP POLICY IF EXISTS admin_action_log_insert ON public.admin_action_log;
-- DROP TABLE IF EXISTS public.admin_action_log;
-- DROP FUNCTION IF EXISTS public.is_app_admin();
-- COMMIT;
-- =============================================================================
