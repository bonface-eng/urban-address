
-- Feature access (per-role defaults + per-user overrides) and carwash commission RLS.
-- ADDITIVE / IDEMPOTENT / RE-RUNNABLE. Does NOT drop existing policies or data.
-- NOT EXECUTED by the assistant. Run on a backup-protected DB.
--
-- Tables touched (new): public.feature_access_defaults, public.feature_access_overrides.
-- Functions (new/replace): public.has_feature(text,text), public.can_manage_feature(text,text),
--   public.normalize_app_role(text), public.is_blocked_profile().
-- Policies (new, additive): carwash_commission_ledger/carwash_jobs/carwash_services
--   select/insert/update by feature. Existing policies remain (Postgres ORs permissive
--   policies) so current access is preserved; this migration ADDS the carwash-cashier
--   path. Review existing policies listed in VERIFY section.
--
-- ROLLBACK (manual, only if needed):
--   DROP POLICY IF EXISTS feature_access_select_carwash_commission_ledger ON public.carwash_commission_ledger;
--   DROP POLICY IF EXISTS feature_access_insert_carwash_commission_ledger ON public.carwash_commission_ledger;
--   DROP POLICY IF EXISTS feature_access_update_carwash_commission_ledger ON public.carwash_commission_ledger;
--   DROP POLICY IF EXISTS feature_access_select_carwash_jobs ON public.carwash_jobs;
--   DROP POLICY IF EXISTS feature_access_insert_carwash_jobs ON public.carwash_jobs;
--   DROP POLICY IF EXISTS feature_access_update_carwash_jobs ON public.carwash_jobs;
--   DROP POLICY IF EXISTS feature_access_select_carwash_services ON public.carwash_services;
--   DROP POLICY IF EXISTS feature_access_insert_carwash_services ON public.carwash_services;
--   DROP POLICY IF EXISTS feature_access_update_carwash_services ON public.carwash_services;
--   DROP TABLE IF EXISTS public.feature_access_overrides;
--   DROP TABLE IF EXISTS public.feature_access_defaults;
--   DROP FUNCTION IF EXISTS public.can_manage_feature(text,text);
--   DROP FUNCTION IF EXISTS public.has_feature(text,text);

-- TXN 1: helper functions
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.normalize_app_role(role_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE upper(trim(coalesce(role_value, '')))
    WHEN 'SUPERADMIN' THEN 'SUPER_ADMIN'
    ELSE upper(trim(coalesce(role_value, '')))
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_blocked_profile(p public.profiles)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(p.disabled, false) = true
      OR lower(coalesce(p.status, 'active')) IN ('suspended', 'deactivated', 'deleted');
$$;
COMMIT;

-- TXN 2: tables
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.feature_access_defaults (
  role text NOT NULL,
  feature_key text NOT NULL,
  level text NOT NULL CHECK (level IN ('none', 'view', 'manage')),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, feature_key)
);

CREATE TABLE IF NOT EXISTS public.feature_access_overrides (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  feature_key text NOT NULL,
  level text NOT NULL CHECK (level IN ('none', 'view', 'manage')),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature_key)
);

CREATE INDEX IF NOT EXISTS idx_feature_access_overrides_user
  ON public.feature_access_overrides(user_id);
COMMIT;

-- TXN 3: RLS for the new tables
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.feature_access_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_access_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS feature_access_defaults_select
  ON public.feature_access_defaults;

CREATE POLICY feature_access_defaults_select
ON public.feature_access_defaults
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE (
      p.id::text = auth.uid()::text
      OR p.uid::text = auth.uid()::text
    )
    AND NOT public.is_blocked_profile(p)
  )
);

DROP POLICY IF EXISTS feature_access_defaults_write_admin
  ON public.feature_access_defaults;

CREATE POLICY feature_access_defaults_write_admin
ON public.feature_access_defaults
FOR ALL TO authenticated
USING (public.is_full_admin())
WITH CHECK (public.is_full_admin());

DROP POLICY IF EXISTS feature_access_overrides_select_self_or_admin
  ON public.feature_access_overrides;

CREATE POLICY feature_access_overrides_select_self_or_admin
ON public.feature_access_overrides
FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR public.is_full_admin()
);

DROP POLICY IF EXISTS feature_access_overrides_write_admin
  ON public.feature_access_overrides;

CREATE POLICY feature_access_overrides_write_admin
ON public.feature_access_overrides
FOR ALL TO authenticated
USING (public.is_full_admin())
WITH CHECK (public.is_full_admin());

COMMIT;

-- TXN 4: has_feature() - SECURITY DEFINER, reads profile + defaults + overrides.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.has_feature(
  p_feature_key text,
  p_min_level text DEFAULT 'view'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_role text;
  v_role_key text;
  v_override text;
  v_default text;
  v_level text;
  v_rank int;
  v_min_rank int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  -- Cast both identifiers to text to support schemas where profiles.uid
  -- is text while auth.uid() returns uuid.
  SELECT *
  INTO v_profile
  FROM public.profiles p
  WHERE (
    p.id::text = v_uid::text
    OR p.uid::text = v_uid::text
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF public.is_blocked_profile(v_profile) THEN
    RETURN false;
  END IF;

  v_role := public.normalize_app_role(v_profile.role);

  -- Full admins/managers always have manage (locked).
  IF v_profile.is_super_admin = true
     OR v_role IN ('ADMIN', 'SUPER_ADMIN', 'MANAGER') THEN
    RETURN true;
  END IF;

  v_min_rank := CASE lower(coalesce(p_min_level, 'view'))
    WHEN 'manage' THEN 2
    WHEN 'view' THEN 1
    ELSE 0
  END;

  SELECT o.level
  INTO v_override
  FROM public.feature_access_overrides o
  WHERE o.user_id = v_profile.id
    AND o.feature_key = p_feature_key
  LIMIT 1;

  IF FOUND THEN
    v_level := v_override;
  ELSE
    v_role_key := v_role;

    IF v_role = 'CASHIER'
       AND EXISTS (
         SELECT 1
         FROM unnest(
           coalesce(v_profile.assigned_units, ARRAY[]::text[])
         ) u
         WHERE upper(u) = 'CARWASH'
       ) THEN
      v_role_key := 'CASHIER_CARWASH';
    END IF;

    SELECT d.level
    INTO v_default
    FROM public.feature_access_defaults d
    WHERE d.role = v_role_key
      AND d.feature_key = p_feature_key
    LIMIT 1;

    IF NOT FOUND AND v_role_key <> v_role THEN
      SELECT d.level
      INTO v_default
      FROM public.feature_access_defaults d
      WHERE d.role = v_role
        AND d.feature_key = p_feature_key
      LIMIT 1;
    END IF;

    v_level := coalesce(v_default, 'none');
  END IF;

  v_rank := CASE v_level
    WHEN 'manage' THEN 2
    WHEN 'view' THEN 1
    ELSE 0
  END;

  RETURN v_rank >= v_min_rank;
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_feature(text, text)
TO authenticated;

-- Table privileges (RLS remains the row-level authority). Missing GRANTs cause
-- PostgREST 403 "permission denied for table" for authenticated users.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.feature_access_defaults TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.feature_access_overrides TO authenticated;

COMMIT;

-- TXN 5: seed role defaults (mirrors src/lib/feature-access.ts). Idempotent.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

INSERT INTO public.feature_access_defaults (role, feature_key, level)
VALUES
  -- SUPERVISOR
  ('SUPERVISOR','dashboard','view'),
  ('SUPERVISOR','settings','view'),
  ('SUPERVISOR','inventory','manage'),
  ('SUPERVISOR','inventory.cost_prices','view'),
  ('SUPERVISOR','services','manage'),
  ('SUPERVISOR','suppliers','manage'),
  ('SUPERVISOR','pos','manage'),
  ('SUPERVISOR','kds','view'),
  ('SUPERVISOR','carwash.queue','manage'),
  ('SUPERVISOR','carwash.attendant_performance','manage'),
  ('SUPERVISOR','carwash.commissions','view'),
  ('SUPERVISOR','carwash.commission_payouts','view'),
  ('SUPERVISOR','sales_history','view'),
  ('SUPERVISOR','customers','view'),
  ('SUPERVISOR','petty_cash_finance','manage'),
  ('SUPERVISOR','business_reports','view'),
  ('SUPERVISOR','staff_registry','view'),
  ('SUPERVISOR','branches','view'),
  ('SUPERVISOR','documents','view'),
  ('SUPERVISOR','support','view'),
  ('SUPERVISOR','help','view'),
  ('SUPERVISOR','live_audio','view'),

  -- CASHIER
  ('CASHIER','dashboard','view'),
  ('CASHIER','settings','view'),
  ('CASHIER','pos','manage'),
  ('CASHIER','kds','view'),
  ('CASHIER','sales_history','view'),
  ('CASHIER','customers','view'),
  ('CASHIER','petty_cash_finance','view'),

  -- CAR WASH CASHIER pseudo-role (commission management only; no services/queue nav)
  ('CASHIER_CARWASH','carwash.attendant_performance','manage'),
  ('CASHIER_CARWASH','carwash.commissions','manage'),
  ('CASHIER_CARWASH','carwash.commission_rates','manage'),
  ('CASHIER_CARWASH','carwash.commission_payouts','manage'),
  ('CASHIER_CARWASH','carwash.queue','none'),
  ('CASHIER_CARWASH','carwash.services','none'),
  ('CASHIER_CARWASH','petty_cash_finance','none'),

  -- STOREKEEPER
  ('STOREKEEPER','dashboard','view'),
  ('STOREKEEPER','settings','view'),
  ('STOREKEEPER','inventory','manage'),
  ('STOREKEEPER','inventory.cost_prices','view'),
  ('STOREKEEPER','services','manage'),
  ('STOREKEEPER','suppliers','manage'),
  ('STOREKEEPER','pos','manage'),

  -- ATTENDANT
  ('ATTENDANT','dashboard','view'),
  ('ATTENDANT','settings','view'),
  ('ATTENDANT','carwash.queue','manage'),
  ('ATTENDANT','carwash.attendant_performance','manage'),
  ('ATTENDANT','carwash.commissions','view'),

  -- KITCHEN
  ('KITCHEN','settings','view'),
  ('KITCHEN','kds','manage')

ON CONFLICT (role, feature_key) DO NOTHING;

COMMIT;

-- TXN 6: additive RLS for carwash commission ledger.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'carwash_commission_ledger'
  ) THEN
    EXECUTE
      'ALTER TABLE public.carwash_commission_ledger ENABLE ROW LEVEL SECURITY';

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_select_carwash_commission_ledger ON public.carwash_commission_ledger';

    EXECUTE $p$
      CREATE POLICY feature_access_select_carwash_commission_ledger
      ON public.carwash_commission_ledger
      FOR SELECT TO authenticated
      USING (
        public.has_feature('carwash.commissions','view')
        OR public.has_feature('carwash.attendant_performance','view')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_insert_carwash_commission_ledger ON public.carwash_commission_ledger';

    EXECUTE $p$
      CREATE POLICY feature_access_insert_carwash_commission_ledger
      ON public.carwash_commission_ledger
      FOR INSERT TO authenticated
      WITH CHECK (
        public.has_feature('carwash.commissions','manage')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_update_carwash_commission_ledger ON public.carwash_commission_ledger';

    EXECUTE $p$
      CREATE POLICY feature_access_update_carwash_commission_ledger
      ON public.carwash_commission_ledger
      FOR UPDATE TO authenticated
      USING (
        public.has_feature('carwash.commissions','manage')
      )
      WITH CHECK (
        public.has_feature('carwash.commissions','manage')
      )
    $p$;
  END IF;
END
$$;

COMMIT;

-- TXN 7: carwash jobs RLS.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'carwash_jobs'
  ) THEN
    EXECUTE
      'ALTER TABLE public.carwash_jobs ENABLE ROW LEVEL SECURITY';

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_select_carwash_jobs ON public.carwash_jobs';

    EXECUTE $p$
      CREATE POLICY feature_access_select_carwash_jobs
      ON public.carwash_jobs
      FOR SELECT TO authenticated
      USING (
        public.has_feature('carwash.queue','view')
        OR public.has_feature('carwash.attendant_performance','view')
        OR public.has_feature('carwash.commissions','view')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_insert_carwash_jobs ON public.carwash_jobs';

    EXECUTE $p$
      CREATE POLICY feature_access_insert_carwash_jobs
      ON public.carwash_jobs
      FOR INSERT TO authenticated
      WITH CHECK (
        public.has_feature('carwash.queue','manage')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_update_carwash_jobs ON public.carwash_jobs';

    EXECUTE $p$
      CREATE POLICY feature_access_update_carwash_jobs
      ON public.carwash_jobs
      FOR UPDATE TO authenticated
      USING (
        public.has_feature('carwash.queue','manage')
      )
      WITH CHECK (
        public.has_feature('carwash.queue','manage')
      )
    $p$;
  END IF;
END
$$;

COMMIT;

-- TXN 8: carwash services RLS.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'carwash_services'
  ) THEN
    EXECUTE
      'ALTER TABLE public.carwash_services ENABLE ROW LEVEL SECURITY';

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_select_carwash_services ON public.carwash_services';

    EXECUTE $p$
      CREATE POLICY feature_access_select_carwash_services
      ON public.carwash_services
      FOR SELECT TO authenticated
      USING (
        public.has_feature('carwash.services','view')
        OR public.has_feature('carwash.queue','view')
        OR public.has_feature('pos','view')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_insert_carwash_services ON public.carwash_services';

    EXECUTE $p$
      CREATE POLICY feature_access_insert_carwash_services
      ON public.carwash_services
      FOR INSERT TO authenticated
      WITH CHECK (
        public.has_feature('carwash.services','manage')
      )
    $p$;

    EXECUTE
      'DROP POLICY IF EXISTS feature_access_update_carwash_services ON public.carwash_services';

    EXECUTE $p$
      CREATE POLICY feature_access_update_carwash_services
      ON public.carwash_services
      FOR UPDATE TO authenticated
      USING (
        public.has_feature('carwash.services','manage')
        OR public.has_feature('carwash.commission_rates','manage')
      )
      WITH CHECK (
        public.has_feature('carwash.services','manage')
        OR public.has_feature('carwash.commission_rates','manage')
      )
    $p$;
  END IF;
END
$$;

COMMIT;

-- VERIFY (read-only):
-- SELECT role, feature_key, level
-- FROM public.feature_access_defaults
-- ORDER BY role, feature_key;

-- SELECT proname
-- FROM pg_proc
-- WHERE proname IN (
--   'has_feature',
--   'normalize_app_role',
--   'is_blocked_profile'
-- );

-- SELECT tablename, policyname, cmd
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename IN (
--     'carwash_commission_ledger',
--     'carwash_jobs',
--     'carwash_services',
--     'feature_access_defaults',
--     'feature_access_overrides'
--   )
-- ORDER BY tablename, policyname;

-- IMPORTANT:
-- Existing permissive policies on carwash tables may still grant access
-- because PostgreSQL combines permissive policies using OR.
-- Review existing policies and tighten them separately after confirming
-- feature-access coverage.
