-- Critical staff POS authorization review and safe policy hardening.
--
-- Grounding: verified against the connected production database in a
-- transaction opened READ ONLY, and against migrations 20261207000019 and
-- 20261208000024. Rahab Mwangi and Ruth Wainaina's active CASHIER profiles
-- resolved as staff with orders.create and CARWASH/STORE/LOUNGE unit access.
-- Therefore this script does not grant additional business permissions or
-- rewrite staff records. It narrows the target role of the existing staff
-- checkout policies from PUBLIC to authenticated; their least-privilege
-- expressions remain unchanged. It is safe to review and repeat.
--
-- IMPORTANT: this does not prove a live checkout succeeds and does not fix the
-- client writer's non-atomic sequential batch implementation. Do not use this
-- as a substitute for capturing the failing PostgREST request and SQLSTATE.

-- SECTION A: PREFLIGHT INSPECTION (read-only)
-- 1. Expected checkout tables and whether RLS is enabled.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'profiles', 'orders', 'order_items', 'inventory', 'carwash_jobs',
    'user_held_bills', 'branches', 'role_permissions', 'system_incidents'
  )
ORDER BY c.relname;

-- 2. Existing policies and their scopes. Check this output before proceeding.
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('orders', 'inventory', 'carwash_jobs', 'user_held_bills', 'profiles')
ORDER BY tablename, policyname;

-- 3. Authorization helper signatures and security mode.
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer, p.proconfig AS function_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_staff', 'is_admin', 'has_permission', 'has_unit_access',
    'can_access_order_unit', 'current_user_role', 'owns_user'
  )
ORDER BY p.proname;

-- 4. Relevant database triggers and functions.
SELECT c.relname AS table_name, t.tgname AS trigger_name,
       p.proname AS function_name, p.prosecdef AS security_definer
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public' AND NOT t.tgisinternal
  AND c.relname IN ('profiles', 'orders', 'inventory', 'carwash_jobs')
ORDER BY c.relname, t.tgname;

-- 5. Constraints/indexes used by checkout and payment flows.
SELECT conrelid::regclass AS table_name, conname, contype,
       pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND conrelid IN (
    'public.orders'::regclass, 'public.order_items'::regclass,
    'public.inventory'::regclass, 'public.carwash_jobs'::regclass
  )
ORDER BY conrelid::regclass::text, conname;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('orders', 'order_items', 'inventory', 'carwash_jobs')
ORDER BY tablename, indexname;

-- SECTION B: ROOT-CAUSE VALIDATION (read-only)
-- 1. Staff profile integrity without returning names, emails, or credentials.
SELECT upper(coalesce(role, '(null)')) AS role,
       upper(coalesce(account_type, '(null)')) AS account_type,
       lower(coalesce(status, '(null)')) AS status,
       lower(coalesce(approval_status, '(null)')) AS approval_status,
       cardinality(assigned_units) AS assigned_unit_count,
       count(*) AS staff_count,
       count(*) FILTER (WHERE uid IS NULL OR uid = '') AS missing_legacy_uid,
       count(*) FILTER (
         WHERE role NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN')
           AND account_type <> 'STAFF'
       ) AS role_account_type_mismatch,
       count(*) FILTER (
         WHERE role NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN')
           AND cardinality(assigned_units) = 0
           AND approval_status <> 'legacy'
       ) AS active_staff_without_units
FROM public.profiles
WHERE account_type = 'STAFF' OR role NOT IN ('CLIENT')
GROUP BY 1, 2, 3, 4, 5
ORDER BY 1, 2, 3, 4, 5;

-- 2. Live policy helper grants by existing role (does not impersonate a user).
SELECT r.id AS role_id, p.id AS permission_id, rp.access_level
FROM public.roles r
CROSS JOIN public.permissions p
LEFT JOIN public.role_permissions rp
  ON rp.role_id = r.id AND rp.permission_id = p.id
WHERE p.id IN ('orders.create', 'pos.carwash', 'pos.store', 'pos.lounge', 'inventory.edit')
  AND r.id IN ('CASHIER', 'STOREKEEPER', 'ATTENDANT', 'MANAGER', 'SUPERVISOR', 'ADMIN')
ORDER BY r.id, p.id;

-- 3. Profile/auth identity linkage. A valid profile must reference an Auth user
-- through profiles.id; uid is a separate compatibility identifier.
SELECT count(*) AS profile_count,
       count(*) FILTER (WHERE p.uid IS NULL OR p.uid = '') AS missing_uid,
       count(*) FILTER (WHERE u.id IS NULL) AS profile_without_auth_user
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id;

-- 4. POS order write trigger inventory (no operational rows are changed).
SELECT t.tgname AS trigger_name, p.proname AS function_name,
       pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public' AND c.relname IN ('orders', 'inventory')
  AND NOT t.tgisinternal
ORDER BY c.relname, t.tgname;

-- SECTION C: SAFE AUTHORIZATION REPAIR
-- Keep the repository-verified business predicates and narrow their policy
-- applicability to signed-in Supabase users. RLS stays enabled. No role,
-- branch, payment, customer, inventory, or historical data is modified.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.orders') IS NULL
     OR to_regclass('public.inventory') IS NULL
     OR to_regclass('public.carwash_jobs') IS NULL
     OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.role_permissions') IS NULL THEN
    RAISE EXCEPTION 'Expected Urban Address POS schema is incomplete; no policy changes were made.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.orders'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.inventory'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.carwash_jobs'::regclass) THEN
    RAISE EXCEPTION 'RLS must be enabled on all POS tables; no policy changes were made.';
  END IF;
  IF to_regprocedure('public.is_staff()') IS NULL
     OR to_regprocedure('public.has_permission(text,text)') IS NULL
     OR to_regprocedure('public.can_access_order_unit(text)') IS NULL
     OR to_regprocedure('public.has_unit_access(text)') IS NULL
     OR to_regprocedure('public.is_approved_customer()') IS NULL
     OR to_regprocedure('public.is_kitchen()') IS NULL
     OR to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.is_management()') IS NULL
     OR to_regprocedure('public.owns_user(text)') IS NULL THEN
    RAISE EXCEPTION 'Expected authorization helpers are missing; no policy changes were made.';
  END IF;
END $$;

DROP POLICY IF EXISTS "orders_insert" ON public.orders;
CREATE POLICY "orders_insert" ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_approved_customer() AND public.owns_user(customer_id)
      AND status IN ('PENDING', 'UNPAID', 'AWAITING_PAYMENT') AND total >= 0)
  );

DROP POLICY IF EXISTS "orders_update" ON public.orders;
CREATE POLICY "orders_update" ON public.orders
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE'
      AND public.has_unit_access('LOUNGE')
      AND public.has_permission('kds.board', 'edit'))
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE'
      AND public.has_unit_access('LOUNGE')
      AND public.has_permission('kds.board', 'edit'))
  );

DROP POLICY IF EXISTS "inventory_update" ON public.inventory;
CREATE POLICY "inventory_update" ON public.inventory
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND unit IS NOT NULL AND public.has_unit_access(unit)
      AND (public.has_permission('inventory.edit', 'edit')
        OR public.has_permission('orders.create', 'create')))
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND unit IS NOT NULL AND public.has_unit_access(unit)
      AND (public.has_permission('inventory.edit', 'edit')
        OR public.has_permission('orders.create', 'create')))
  );

DROP POLICY IF EXISTS "carwash_jobs_insert" ON public.carwash_jobs;
CREATE POLICY "carwash_jobs_insert" ON public.carwash_jobs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.has_unit_access('CARWASH')
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_approved_customer() AND public.owns_user(customer_id))
  );

COMMIT;

-- SECTION D: TRANSACTION INTEGRITY
-- In the verified schema, orders has a trigger that rebuilds order_items as part
-- of that PostgreSQL statement. The current application compatibility writer
-- still sends each writeBatch operation as a separate PostgREST request, so
-- order + inventory + carwash_jobs are NOT one database transaction. This
-- script deliberately does not invent an RPC signature or trust client prices.
-- A server-authoritative atomic checkout RPC must be designed and integrated in
-- the application before claiming end-to-end checkout atomicity.
SELECT n.nspname AS schema_name, p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer, p.proconfig AS function_settings
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('sync_order_items_from_order', 'validate_order_product_department',
                    'enforce_inventory_stock_rules');

-- SECTION E: VALIDATION (read-only)
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('orders', 'inventory', 'carwash_jobs')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND policyname IN ('orders_insert', 'orders_update', 'inventory_update', 'carwash_jobs_insert')
ORDER BY tablename, policyname;

-- The policies above are not unrestricted: they call the existing active-staff,
-- assigned-unit and permission helpers. Confirm no policy added by this repair
-- contains a literal unconditional predicate.
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND policyname IN ('orders_insert', 'orders_update', 'inventory_update', 'carwash_jobs_insert')
  AND (qual = 'true' OR with_check = 'true');

-- SECTION F: ROLLBACK AND RECOVERY
-- To restore the repository/live pre-repair policy scopes, run the following
-- transaction. It restores the same tested predicates with TO public, as used
-- by migrations 20261207000019 and 20261208000024. Do not run if subsequent
-- reviewed policy changes have been made.
--
-- BEGIN;
-- DROP POLICY IF EXISTS "orders_insert" ON public.orders;
-- CREATE POLICY "orders_insert" ON public.orders FOR INSERT TO public WITH CHECK (
--   (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type)
--     AND public.has_permission('orders.create', 'create'))
--   OR (public.is_approved_customer() AND public.owns_user(customer_id)
--     AND status IN ('PENDING', 'UNPAID', 'AWAITING_PAYMENT') AND total >= 0)
-- );
-- DROP POLICY IF EXISTS "orders_update" ON public.orders;
-- CREATE POLICY "orders_update" ON public.orders FOR UPDATE TO public
--   USING (public.is_admin()
--     OR (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type)
--       AND public.has_permission('orders.create', 'create'))
--     OR (public.is_kitchen() AND upper(type) = 'LOUNGE' AND public.has_unit_access('LOUNGE')
--       AND public.has_permission('kds.board', 'edit')))
--   WITH CHECK (public.is_admin()
--     OR (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type)
--       AND public.has_permission('orders.create', 'create'))
--     OR (public.is_kitchen() AND upper(type) = 'LOUNGE' AND public.has_unit_access('LOUNGE')
--       AND public.has_permission('kds.board', 'edit')));
-- DROP POLICY IF EXISTS "inventory_update" ON public.inventory;
-- CREATE POLICY "inventory_update" ON public.inventory FOR UPDATE TO public
--   USING (public.is_admin()
--     OR (public.is_staff() AND NOT public.is_kitchen() AND unit IS NOT NULL AND public.has_unit_access(unit)
--       AND (public.has_permission('inventory.edit', 'edit') OR public.has_permission('orders.create', 'create'))))
--   WITH CHECK (public.is_admin()
--     OR (public.is_staff() AND NOT public.is_kitchen() AND unit IS NOT NULL AND public.has_unit_access(unit)
--       AND (public.has_permission('inventory.edit', 'edit') OR public.has_permission('orders.create', 'create'))));
-- DROP POLICY IF EXISTS "carwash_jobs_insert" ON public.carwash_jobs;
-- CREATE POLICY "carwash_jobs_insert" ON public.carwash_jobs FOR INSERT TO public WITH CHECK (
--   public.is_admin()
--   OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
--     AND public.has_permission('orders.create', 'create'))
--   OR (public.is_approved_customer() AND public.owns_user(customer_id))
-- );
-- COMMIT;
