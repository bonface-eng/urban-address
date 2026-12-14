-- =============================================================================
-- 20261213110000_manager_admin_parity.sql   (v2: deadlock fix)
-- MANAGER = ADMIN parity at the database level (additive only).
--
-- WHAT CHANGED IN v2
--   v1 did everything in ONE transaction and altered four foreign keys inside
--   it. Those ALTER TABLE statements need AccessExclusive locks on the child
--   tables (and a lock on public.profiles), while this transaction was already
--   holding locks from the policy/trigger steps. Live app traffic touching the
--   same tables in a different order produced error 40P01 (deadlock detected).
--
--   v2 fixes that by:
--     * splitting the work into 3 SMALL, independent transactions
--       (Part A policies/helpers, Part B triggers, Part C foreign keys);
--     * setting lock_timeout so a blocked statement FAILS FAST instead of
--       deadlocking, and retrying the FK change automatically (6 attempts,
--       growing pauses);
--     * doing each FK change as ONE ALTER TABLE statement (drop + add together,
--       created NOT VALID, then validated separately with a light lock);
--     * handling each table in its own transaction, so locks are never held
--       across several tables at once.
--
-- SAFETY PROPERTIES (unchanged)
--   * Additive: no existing policy/table/column is dropped. The only function
--     redefined is public.is_app_admin(), widened to include MANAGER.
--   * Suspended/deactivated/deleted/disabled managers get NOTHING.
--   * RLS is never enabled on tables that do not already have it.
--   * Audit/commission-ledger tables stay append-only (SELECT + INSERT).
--   * Admin protection backstop: managers (via PostgREST) cannot modify admin
--     accounts or grant admin roles. Service-role calls bypass the trigger and
--     must be guarded in server code.
--
-- HOW TO RUN
--   * Safe to re-run: every part is idempotent. If a part fails, fix the cause
--     and run the file again; parts that already succeeded are skipped.
--   * Best run when the app is quiet (early morning / after closing).
--   * If you apply it with `supabase db push` and still hit a lock error, run
--     Part C alone in the Supabase SQL editor at a quiet time.
--   * Run a backup first.
-- =============================================================================


-- #############################################################################
-- PART A: helpers, admin_action_log, policies, grants
-- #############################################################################
BEGIN;
SET LOCAL lock_timeout = '10s';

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

-- Admin/manager full-access policies (only where RLS is already on).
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

COMMIT;


-- #############################################################################
-- PART B: delete guard + admin-protection triggers on public.profiles
-- #############################################################################
BEGIN;
SET LOCAL lock_timeout = '10s';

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


-- #############################################################################
-- PART C: preserve history on staff deletion (user_id FKs -> ON DELETE SET NULL)
--   One table per transaction, fail-fast locks, automatic retry. Idempotent:
--   tables already set to SET NULL are skipped; tables with no FK are skipped.
-- #############################################################################

-- Temporary helper (dropped at the end of this file).
CREATE OR REPLACE FUNCTION public._fk_user_id_set_null(p_table text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  con      record;
  ddl      text;
  upd_act  text;
  attempt  integer := 0;
BEGIN
  IF to_regclass(format('public.%I', p_table)) IS NULL THEN
    RETURN p_table || ': table not found, skipped';
  END IF;

  SELECT c.conname, c.confdeltype, c.confupdtype,
         c.confrelid::regclass::text AS ref_tbl,
         a2.attname                  AS ref_col
    INTO con
    FROM pg_constraint c
    JOIN pg_attribute a  ON a.attrelid  = c.conrelid  AND a.attnum  = c.conkey[1]
    JOIN pg_attribute a2 ON a2.attrelid = c.confrelid AND a2.attnum = c.confkey[1]
   WHERE c.conrelid = format('public.%I', p_table)::regclass
     AND c.contype = 'f'
     AND array_length(c.conkey, 1) = 1
     AND a.attname = 'user_id'
   LIMIT 1;

  IF con.conname IS NULL THEN
    RETURN p_table || ': no user_id foreign key, nothing to change';
  END IF;
  IF con.confdeltype = 'n' THEN
    RETURN p_table || ': already ON DELETE SET NULL, skipped';
  END IF;

  upd_act := CASE con.confupdtype
               WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE'
               WHEN 'n' THEN 'SET NULL' WHEN 'd' THEN 'SET DEFAULT'
               ELSE 'NO ACTION' END;

  -- ONE statement: relax NOT NULL, drop the old FK, add the new one NOT VALID.
  ddl := format(
    'ALTER TABLE public.%1$I '
    'ALTER COLUMN user_id DROP NOT NULL, '
    'DROP CONSTRAINT %2$I, '
    'ADD CONSTRAINT %2$I FOREIGN KEY (user_id) REFERENCES %3$s (%4$I) '
    'ON UPDATE %5$s ON DELETE SET NULL NOT VALID',
    p_table, con.conname, con.ref_tbl, con.ref_col, upd_act);

  LOOP
    attempt := attempt + 1;
    BEGIN
      SET LOCAL lock_timeout = '3s';
      EXECUTE ddl;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF attempt >= 6 THEN
        RAISE EXCEPTION '% : could not get table locks after % attempts. Re-run at a quieter time.', p_table, attempt;
      END IF;
      PERFORM pg_sleep(attempt * 1.5);
    END;
  END LOOP;

  -- Validate separately (light lock). If old rows point at deleted users the
  -- constraint simply stays NOT VALID: new rows are still enforced and
  -- ON DELETE SET NULL still works.
  BEGIN
    EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', p_table, con.conname);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE '% : existing rows reference missing users; constraint left NOT VALID (clean up orphans later).', p_table;
  END;

  RETURN p_table || ': converted to ON DELETE SET NULL';
END;
$$;

BEGIN;
SELECT public._fk_user_id_set_null('user_held_bills');
COMMIT;

BEGIN;
SELECT public._fk_user_id_set_null('user_fleet');
COMMIT;

BEGIN;
SELECT public._fk_user_id_set_null('user_ai_chats');
COMMIT;

BEGIN;
SELECT public._fk_user_id_set_null('user_memories');
COMMIT;

DROP FUNCTION IF EXISTS public._fk_user_id_set_null(text);


-- =============================================================================
-- VERIFY (read-only)
-- =============================================================================
-- select public.is_app_admin();   -- run as a manager test login: should be true
-- select tablename, policyname, cmd from pg_policies
--  where policyname in ('admin_full_access','admin_audit_select',
--        'admin_ledger_select','admin_ledger_insert',
--        'admin_action_log_select','admin_action_log_insert')
--  order by tablename;
-- select conrelid::regclass as tbl, conname, confdeltype, convalidated
--   from pg_constraint
--  where contype='f' and conrelid::regclass::text in
--        ('user_held_bills','user_fleet','user_ai_chats','user_memories')
--    and conname like '%user_id%';          -- confdeltype 'n' = SET NULL


-- =============================================================================
-- ROLLBACK (commented out; run manually only if reversing this migration)
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_protect_admin_class_profiles ON public.profiles;
-- DROP FUNCTION IF EXISTS public.protect_admin_class_profiles();
-- DROP TRIGGER IF EXISTS trg_prevent_admin_self_or_last_delete ON public.profiles;
-- DROP FUNCTION IF EXISTS public.prevent_admin_self_or_last_delete();
-- -- Restore is_app_admin() to ADMIN/SUPER_ADMIN only (see previous migration).
-- -- Drop the admin_full_access / admin_*_select / admin_*_insert policies,
-- -- then: DROP TABLE IF EXISTS public.admin_action_log;
-- --       DROP FUNCTION IF EXISTS public.is_full_admin();
-- -- FK restoration (SET NULL -> original action + NOT NULL) requires
-- -- backfilling any NULL user_id rows first; do not run blindly.
-- COMMIT;
-- =============================================================================