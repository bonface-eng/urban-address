-- Establish one immutable primary administrator and require explicit review for
-- new staff identities. Existing active staff remain operational as LEGACY until
-- the Primary Super Admin reviews them; customers are unaffected.
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS requested_role text,
  ADD COLUMN IF NOT EXISTS requested_units text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS approval_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_by uuid,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_approval_status_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_approval_status_check
  CHECK (approval_status IN ('legacy', 'pending', 'approved', 'rejected'));
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_status_check
  CHECK (status IN ('active', 'suspended', 'deactivated', 'deleted'));
CREATE INDEX IF NOT EXISTS idx_profiles_staff_approval
  ON public.profiles (approval_status, approval_requested_at DESC)
  WHERE account_type = 'STAFF';

-- Existing customer accounts remain customer accounts. Existing staff are marked
-- LEGACY for explicit review instead of silently being approved or locked out.
UPDATE public.profiles
SET approval_status = CASE WHEN account_type = 'CLIENT' OR role = 'CLIENT' THEN 'approved' ELSE 'legacy' END
WHERE approval_status = 'legacy';

CREATE TABLE IF NOT EXISTS public.staff_account_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  target_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'REQUESTED', 'APPROVED', 'REJECTED', 'ROLE_CHANGED', 'SUSPENDED', 'REACTIVATED', 'DEACTIVATED'
  )),
  previous_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  new_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  module text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_account_audit_target_created
  ON public.staff_account_audit (target_user_id, created_at DESC);
ALTER TABLE public.staff_account_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_account_audit FROM anon, authenticated, public;
GRANT SELECT ON public.staff_account_audit TO authenticated;
GRANT ALL ON public.staff_account_audit TO service_role;
DROP POLICY IF EXISTS staff_account_audit_primary_read ON public.staff_account_audit;
CREATE POLICY staff_account_audit_primary_read ON public.staff_account_audit
  FOR SELECT TO authenticated USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);

-- Only the immutable Primary Super Admin may edit the permission matrix or admin roster.
DROP POLICY IF EXISTS role_permissions_admin ON public.role_permissions;
DROP POLICY IF EXISTS role_permissions_write ON public.role_permissions;
DROP POLICY IF EXISTS role_permissions_primary_manage ON public.role_permissions;
CREATE POLICY role_permissions_primary_manage ON public.role_permissions
  FOR ALL TO authenticated USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid)
  WITH CHECK (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);
DROP POLICY IF EXISTS roles_admin ON public.roles;
DROP POLICY IF EXISTS roles_primary_manage ON public.roles;
CREATE POLICY roles_primary_manage ON public.roles FOR ALL TO authenticated
  USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid)
  WITH CHECK (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);
DROP POLICY IF EXISTS permissions_admin ON public.permissions;
DROP POLICY IF EXISTS permissions_primary_manage ON public.permissions;
CREATE POLICY permissions_primary_manage ON public.permissions FOR ALL TO authenticated
  USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid)
  WITH CHECK (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);
DROP POLICY IF EXISTS "admins_write_super" ON public.admins;
CREATE POLICY "admins_write_super" ON public.admins
  FOR ALL TO authenticated USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid)
  WITH CHECK (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK ((id = auth.uid() AND role = 'CLIENT')
    OR auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);
DROP POLICY IF EXISTS "profiles_delete" ON public.profiles;
CREATE POLICY "profiles_delete" ON public.profiles FOR DELETE TO authenticated
  USING (auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid);

-- Canonical identity check. Neither email nor JWT/user-editable metadata grants
-- Primary Super Admin authority.
CREATE OR REPLACE FUNCTION public.is_primary_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_primary_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'SUPER_ADMIN' AND p.is_super_admin = true
        AND p.disabled = false AND p.status = 'active'
        AND p.approval_status IN ('approved', 'legacy')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'ADMIN'
      AND p.disabled = false AND p.status = 'active'
      AND p.approval_status IN ('approved', 'legacy')
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN 'ANON'
    WHEN public.is_primary_super_admin() THEN 'SUPER_ADMIN'
    WHEN EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
      AND (p.disabled OR p.status <> 'active' OR p.approval_status NOT IN ('approved', 'legacy')))
      THEN 'DISABLED'
    ELSE COALESCE((SELECT upper(p.role) FROM public.profiles p WHERE p.id = auth.uid()), 'CLIENT')
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_role(required_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    (upper(required_role) = 'SUPER_ADMIN' AND public.is_super_admin())
    OR (upper(required_role) = 'ADMIN' AND public.is_admin())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
      AND upper(p.role) = upper(required_role) AND p.disabled = false
      AND p.status = 'active' AND p.approval_status IN ('approved', 'legacy'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
      AND p.role NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN')
      AND p.account_type = 'STAFF' AND p.disabled = false AND p.status = 'active'
      AND p.approval_status IN ('approved', 'legacy'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_kitchen()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$ SELECT public.is_staff() AND public.current_user_role() = 'KITCHEN'; $$;

CREATE OR REPLACE FUNCTION public.is_management()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$ SELECT public.is_admin() OR (public.is_staff() AND public.current_user_role() IN ('MANAGER', 'SUPERVISOR')); $$;

CREATE OR REPLACE FUNCTION public.is_audio_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$ SELECT public.is_admin(); $$;

CREATE OR REPLACE FUNCTION public.has_permission(required_perm text, required_level text DEFAULT 'view')
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_role text;
  caller_level text;
  levels text[] := ARRAY['view', 'create', 'edit', 'delete', 'manage'];
BEGIN
  IF NOT public.is_staff() THEN RETURN false; END IF;
  IF public.is_super_admin() THEN RETURN true; END IF;
  caller_role := public.current_user_role();
  IF caller_role = 'ADMIN' THEN
    RETURN required_perm NOT IN ('system.errors', 'users.manage_admins');
  END IF;
  SELECT access_level INTO caller_level FROM public.role_permissions
  WHERE role_id = caller_role AND permission_id = required_perm;
  IF caller_level IS NULL THEN RETURN false; END IF;
  RETURN array_position(levels, caller_level) >= array_position(levels, required_level);
END;
$$;

CREATE OR REPLACE FUNCTION public.request_staff_access(requested_role text, requested_units text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  actor uuid := auth.uid();
  normalized_role text := upper(trim(COALESCE(requested_role, '')));
  safe_units text[] := COALESCE(requested_units, '{}');
  old_state jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF actor = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN
    RAISE EXCEPTION 'Primary Super Admin does not need staff approval.';
  END IF;
  IF normalized_role NOT IN ('ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN') THEN
    RAISE EXCEPTION 'Select a valid staff role.';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(safe_units) u WHERE u NOT IN ('LOUNGE', 'STORE', 'CARWASH')) THEN
    RAISE EXCEPTION 'Select valid business units.';
  END IF;
  IF cardinality(safe_units) = 0 THEN RAISE EXCEPTION 'Select at least one business unit.'; END IF;
  PERFORM set_config('app.staff_approval_rpc', 'true', true);

  SELECT jsonb_build_object('role', role, 'account_type', account_type,
    'approval_status', approval_status, 'status', status) INTO old_state
  FROM public.profiles WHERE id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile is missing.'; END IF;
  IF (SELECT status FROM public.profiles WHERE id = actor) IN ('suspended', 'deactivated', 'deleted') THEN
    RAISE EXCEPTION 'This account is not eligible to request staff access.';
  END IF;
  IF (SELECT account_type FROM public.profiles WHERE id = actor) = 'STAFF'
     AND (SELECT approval_status FROM public.profiles WHERE id = actor) = 'pending' THEN
    RAISE EXCEPTION 'A staff access request is already awaiting review.';
  END IF;
  IF (SELECT role FROM public.profiles WHERE id = actor) <> 'CLIENT'
     AND (SELECT approval_status FROM public.profiles WHERE id = actor) IN ('approved', 'legacy') THEN
    RAISE EXCEPTION 'This account already has active staff access.';
  END IF;

  UPDATE public.profiles SET role = 'CLIENT', account_type = 'STAFF', is_super_admin = false,
    approval_status = 'pending', requested_role = normalized_role,
    requested_units = ARRAY(SELECT DISTINCT u FROM unnest(safe_units) u),
    approval_requested_at = now(), approved_at = NULL, approved_by = NULL,
    rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL,
    updated_at = now(), updated_at_ms = (extract(epoch from now()) * 1000)::bigint
  WHERE id = actor;
  INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
  VALUES (actor, actor, 'REQUESTED', old_state,
    jsonb_build_object('requested_role', normalized_role, 'requested_units', safe_units, 'approval_status', 'pending'), 'staff');
  RETURN jsonb_build_object('ok', true, 'approval_status', 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_staff_access(
  target_user_id uuid, approve boolean, final_role text DEFAULT NULL,
  final_units text[] DEFAULT NULL, decision_reason text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  actor uuid := auth.uid();
  target public.profiles%ROWTYPE;
  normalized_role text := upper(trim(COALESCE(final_role, '')));
BEGIN
  IF NOT public.is_primary_super_admin() THEN RAISE EXCEPTION 'Primary Super Admin approval is required.' USING ERRCODE = '42501'; END IF;
  IF target_user_id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN RAISE EXCEPTION 'Primary Super Admin cannot be changed.'; END IF;
  SELECT * INTO target FROM public.profiles WHERE id = target_user_id FOR UPDATE;
  IF NOT FOUND OR target.approval_status <> 'pending' OR target.account_type <> 'STAFF' THEN
    RAISE EXCEPTION 'Only pending staff requests can be decided.';
  END IF;
  IF approve AND normalized_role NOT IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN') THEN
    RAISE EXCEPTION 'Select a valid final role.';
  END IF;
  IF NOT approve AND (decision_reason IS NULL OR length(trim(decision_reason)) < 2) THEN
    RAISE EXCEPTION 'A short reason is required when rejecting an application.';
  END IF;
  IF COALESCE(final_units, target.requested_units) IS NULL OR EXISTS (
    SELECT 1 FROM unnest(COALESCE(final_units, target.requested_units)) u WHERE u NOT IN ('LOUNGE', 'STORE', 'CARWASH')
  ) THEN RAISE EXCEPTION 'Select valid business units.'; END IF;
  IF cardinality(COALESCE(final_units, target.requested_units)) = 0 THEN
    RAISE EXCEPTION 'Assign at least one business unit before approval.';
  END IF;
  PERFORM set_config('app.staff_approval_rpc', 'true', true);

  UPDATE public.profiles SET
    role = CASE WHEN approve THEN normalized_role ELSE 'CLIENT' END,
    account_type = CASE WHEN approve THEN 'STAFF' ELSE 'STAFF' END,
    is_super_admin = approve AND normalized_role = 'SUPER_ADMIN',
    assigned_units = CASE WHEN approve THEN COALESCE(final_units, target.requested_units) ELSE '{}'::text[] END,
    station_authorizations = CASE WHEN approve THEN to_jsonb(COALESCE(final_units, target.requested_units)) ELSE '[]'::jsonb END,
    approval_status = CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
    approved_at = CASE WHEN approve THEN now() ELSE NULL END,
    approved_by = CASE WHEN approve THEN actor ELSE NULL END,
    rejected_at = CASE WHEN approve THEN NULL ELSE now() END,
    rejected_by = CASE WHEN approve THEN NULL ELSE actor END,
    rejection_reason = CASE WHEN approve THEN NULL ELSE trim(decision_reason) END,
    updated_by = actor::text, updated_at = now(), updated_at_ms = (extract(epoch from now()) * 1000)::bigint
  WHERE id = target_user_id;
  INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
  VALUES (actor, target_user_id, CASE WHEN approve THEN 'APPROVED' ELSE 'REJECTED' END,
    jsonb_build_object('role', target.role, 'approval_status', target.approval_status),
    jsonb_build_object('role', CASE WHEN approve THEN normalized_role ELSE 'CLIENT' END,
      'approval_status', CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
      'units', CASE WHEN approve THEN COALESCE(final_units, target.requested_units) ELSE '{}'::text[] END,
      'reason', CASE WHEN approve THEN NULL ELSE trim(decision_reason) END), 'staff');
  RETURN jsonb_build_object('ok', true, 'target_user_id', target_user_id, 'approval_status', CASE WHEN approve THEN 'approved' ELSE 'rejected' END);
END;
$$;

REVOKE ALL ON FUNCTION public.request_staff_access(text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.decide_staff_access(uuid, boolean, text, text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_staff_access(text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_staff_access(uuid, boolean, text, text[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_protect_profile_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN
      RAISE EXCEPTION 'The Primary Super Admin profile cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL AND NEW.id = auth.uid() THEN
    NEW.role := 'CLIENT'; NEW.account_type := 'CLIENT'; NEW.is_super_admin := false;
    NEW.approval_status := 'approved'; NEW.requested_role := NULL; NEW.requested_units := '{}';
    NEW.status := 'active'; NEW.disabled := false;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid AND auth.uid() IS NOT NULL THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
      OR NEW.status IS DISTINCT FROM OLD.status OR NEW.disabled IS DISTINCT FROM OLD.disabled
      OR NEW.account_type IS DISTINCT FROM OLD.account_type OR NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
      RAISE EXCEPTION 'The Primary Super Admin identity and authority are immutable.';
    END IF;
  ELSIF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT public.is_primary_super_admin()
    AND current_setting('app.staff_approval_rpc', true) IS DISTINCT FROM 'true' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.account_type IS DISTINCT FROM OLD.account_type
      OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
      OR NEW.requested_role IS DISTINCT FROM OLD.requested_role OR NEW.requested_units IS DISTINCT FROM OLD.requested_units
      OR NEW.status IS DISTINCT FROM OLD.status OR NEW.disabled IS DISTINCT FROM OLD.disabled THEN
      RAISE EXCEPTION 'Only Primary Super Admin can change staff roles, approval, or account status.';
    END IF;
  END IF;

  IF NEW.status = 'suspended' OR NEW.status = 'deactivated' OR NEW.status = 'deleted' THEN NEW.disabled := true;
  ELSIF NEW.status = 'active' THEN NEW.disabled := false;
  END IF;
  NEW.updated_at := now(); NEW.updated_at_ms := (extract(epoch from now()) * 1000)::bigint;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_audit_staff_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  event_action text;
  event_actor uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('app.staff_approval_rpc', true) IS DISTINCT FROM 'true'
    AND OLD.account_type = 'STAFF' AND (
    OLD.role IS DISTINCT FROM NEW.role OR OLD.status IS DISTINCT FROM NEW.status
    OR OLD.disabled IS DISTINCT FROM NEW.disabled OR OLD.approval_status IS DISTINCT FROM NEW.approval_status
  ) THEN
    event_action := CASE
      WHEN OLD.approval_status = 'pending' AND NEW.approval_status = 'approved' THEN 'APPROVED'
      WHEN OLD.approval_status = 'pending' AND NEW.approval_status = 'rejected' THEN 'REJECTED'
      WHEN OLD.status = 'suspended' AND NEW.status = 'active' THEN 'REACTIVATED'
      WHEN NEW.status = 'deactivated' THEN 'DEACTIVATED'
      WHEN NEW.status IN ('suspended','deleted') THEN 'SUSPENDED'
      ELSE 'ROLE_CHANGED' END;
    event_actor := auth.uid();
    IF event_actor IS NULL AND NEW.updated_by ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      event_actor := NEW.updated_by::uuid;
    END IF;
    INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
    VALUES (event_actor, NEW.id, event_action,
      jsonb_build_object('role', OLD.role, 'status', OLD.status, 'disabled', OLD.disabled, 'approval_status', OLD.approval_status),
      jsonb_build_object('role', NEW.role, 'status', NEW.status, 'disabled', NEW.disabled, 'approval_status', NEW.approval_status), 'staff');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_lifecycle ON public.profiles;
CREATE TRIGGER trg_protect_profile_lifecycle BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.trg_protect_profile_lifecycle();
DROP TRIGGER IF EXISTS trg_audit_staff_lifecycle ON public.profiles;
CREATE TRIGGER trg_audit_staff_lifecycle AFTER UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.trg_audit_staff_lifecycle();

-- Pending/rejected staff retain their identity for future review, but only approved
-- customer accounts may use the customer self-service order paths.
CREATE OR REPLACE FUNCTION public.is_approved_customer()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid()
    AND p.account_type = 'CLIENT' AND p.role = 'CLIENT' AND p.status = 'active'
    AND p.disabled = false AND p.approval_status IN ('approved', 'legacy'));
$$;
CREATE OR REPLACE FUNCTION public.has_unit_access(required_unit text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT upper(required_unit) IN ('LOUNGE','STORE','CARWASH') AND (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.account_type = 'STAFF'
        AND p.status = 'active' AND p.disabled = false AND p.approval_status IN ('approved','legacy')
        AND (upper(required_unit) = ANY(p.assigned_units)
          OR (p.approval_status = 'legacy' AND cardinality(p.assigned_units) = 0))
    )
  );
$$;
CREATE OR REPLACE FUNCTION public.can_access_order_unit(order_type text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT CASE upper(COALESCE(order_type,''))
    WHEN 'LOUNGE' THEN public.has_unit_access('LOUNGE')
    WHEN 'STORE' THEN public.has_unit_access('STORE')
    WHEN 'CARWASH' THEN public.has_unit_access('CARWASH')
    ELSE false END;
$$;

-- Unit-aware access for the POS tables. The identity/approval checks are inside
-- these policies so direct API calls receive the same restrictions as the UI.
DROP POLICY IF EXISTS "inventory_select" ON public.inventory;
CREATE POLICY "inventory_select" ON public.inventory FOR SELECT USING (
  public.is_admin() OR (public.is_staff() AND unit IS NOT NULL AND public.has_unit_access(unit))
);
DROP POLICY IF EXISTS "inventory_insert" ON public.inventory;
CREATE POLICY "inventory_insert" ON public.inventory FOR INSERT WITH CHECK (
  public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND unit IS NOT NULL
    AND public.has_unit_access(unit) AND public.has_permission('inventory.edit','edit'))
);
DROP POLICY IF EXISTS "inventory_update" ON public.inventory;
CREATE POLICY "inventory_update" ON public.inventory FOR UPDATE
  USING (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND unit IS NOT NULL AND public.has_unit_access(unit)
    AND public.has_permission('inventory.edit','edit')))
  WITH CHECK (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND unit IS NOT NULL AND public.has_unit_access(unit)
    AND public.has_permission('inventory.edit','edit')));

DROP POLICY IF EXISTS "orders_select" ON public.orders;
CREATE POLICY "orders_select" ON public.orders FOR SELECT USING (
  public.is_admin()
  OR (public.is_staff() AND public.can_access_order_unit(type) AND (
    public.has_permission('orders.view_all','view')
    OR (public.current_user_role() = 'KITCHEN' AND upper(type) = 'LOUNGE' AND public.has_permission('kds.board','view'))
  ))
  OR (public.is_approved_customer() AND public.owns_user(cashier_id))
  OR (public.is_approved_customer() AND public.owns_user(customer_id))
);
DROP POLICY IF EXISTS "orders_insert" ON public.orders;
CREATE POLICY "orders_insert" ON public.orders FOR INSERT WITH CHECK (
  (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type)
    AND public.has_permission('orders.create','create'))
  OR (public.is_approved_customer() AND public.owns_user(customer_id)
    AND status IN ('PENDING','UNPAID','AWAITING_PAYMENT') AND total >= 0)
);
DROP POLICY IF EXISTS "orders_update" ON public.orders;
CREATE POLICY "orders_update" ON public.orders FOR UPDATE
  USING (public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type) AND public.has_permission('orders.create','create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE' AND public.has_unit_access('LOUNGE') AND public.has_permission('kds.board','edit')))
  WITH CHECK (public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen() AND public.can_access_order_unit(type) AND public.has_permission('orders.create','create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE' AND public.has_unit_access('LOUNGE') AND public.has_permission('kds.board','edit')));
DROP POLICY IF EXISTS "order_items_select" ON public.order_items;
CREATE POLICY "order_items_select" ON public.order_items FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id AND (
    public.is_admin()
    OR (public.is_staff() AND public.can_access_order_unit(o.type) AND (
      public.has_permission('orders.view_all','view')
      OR (public.current_user_role() = 'KITCHEN' AND upper(o.type) = 'LOUNGE' AND public.has_permission('kds.board','view'))
    ))
    OR (public.is_approved_customer() AND (public.owns_user(o.cashier_id) OR public.owns_user(o.customer_id)))
  ))
);
DROP POLICY IF EXISTS "carwash_jobs_select" ON public.carwash_jobs;
CREATE POLICY "carwash_jobs_select" ON public.carwash_jobs FOR SELECT USING (
  (public.is_admin() OR (public.is_staff() AND public.has_unit_access('CARWASH') AND public.has_permission('carwash.queue','view')))
  OR (public.is_approved_customer() AND public.owns_user(customer_id))
);
DROP POLICY IF EXISTS "carwash_jobs_insert" ON public.carwash_jobs;
CREATE POLICY "carwash_jobs_insert" ON public.carwash_jobs FOR INSERT WITH CHECK (
  (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('orders.create','create')))
  OR (public.is_approved_customer() AND public.owns_user(customer_id))
);
DROP POLICY IF EXISTS "carwash_jobs_update" ON public.carwash_jobs;
CREATE POLICY "carwash_jobs_update" ON public.carwash_jobs FOR UPDATE
  USING (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('carwash.queue','edit')))
  WITH CHECK (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('carwash.queue','edit')));
DROP POLICY IF EXISTS "vehicles_select" ON public.vehicles;
CREATE POLICY "vehicles_select" ON public.vehicles FOR SELECT USING (
  public.is_admin() OR (public.is_staff() AND public.has_unit_access('CARWASH'))
);
DROP POLICY IF EXISTS "vehicles_write" ON public.vehicles;
DROP POLICY IF EXISTS "vehicles_update" ON public.vehicles;
DROP POLICY IF EXISTS "vehicles_delete" ON public.vehicles;
CREATE POLICY "vehicles_write" ON public.vehicles FOR INSERT
  WITH CHECK (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('carwash.queue','edit')));
CREATE POLICY "vehicles_update" ON public.vehicles FOR UPDATE
  USING (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('carwash.queue','edit')))
  WITH CHECK (public.is_admin() OR (public.is_staff() AND NOT public.is_kitchen() AND public.has_unit_access('CARWASH')
    AND public.has_permission('carwash.queue','edit')));
CREATE POLICY "vehicles_delete" ON public.vehicles FOR DELETE USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  normalized_email text := lower(trim(COALESCE(NEW.email, '')));
  resolved_name text := COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(normalized_email, '@', 1), 'Urban Member');
  primary_user boolean := NEW.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid;
BEGIN
  INSERT INTO public.profiles (id, uid, firebase_id, email, display_name, role, account_type,
    is_super_admin, disabled, status, approval_status, email_verified, created_at_ms)
  VALUES (NEW.id, COALESCE(NULLIF(NEW.raw_app_meta_data ->> 'firebase_uid', ''), NEW.id::text),
    COALESCE(NULLIF(NEW.raw_app_meta_data ->> 'firebase_uid', ''), NEW.id::text), normalized_email,
    resolved_name, CASE WHEN primary_user THEN 'SUPER_ADMIN' ELSE 'CLIENT' END,
    CASE WHEN primary_user THEN 'STAFF' ELSE 'CLIENT' END, primary_user, false, 'active', 'approved',
    NEW.email_confirmed_at IS NOT NULL, (extract(epoch from COALESCE(NEW.created_at, now())) * 1000)::bigint)
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    role = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'SUPER_ADMIN' ELSE public.profiles.role END,
    account_type = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'STAFF' ELSE public.profiles.account_type END,
    is_super_admin = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN true ELSE public.profiles.is_super_admin END,
    approval_status = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'approved' ELSE public.profiles.approval_status END,
    email_verified = EXCLUDED.email_verified,
    updated_at = now();
  RETURN NEW;
END;
$$;

-- Promote the supplied existing Auth UUID, never by mutable email matching.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid) THEN
    RAISE EXCEPTION 'Primary Super Admin Auth user 249ed576-5541-47f5-a6ca-fcfac34b376c was not found; migration stopped.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid
    AND lower(email) = 'bonfacewana3072@gmail.com') THEN
    RAISE EXCEPTION 'The supplied Primary Super Admin UUID does not match the expected existing account email; migration stopped.';
  END IF;
END $$;

-- Preserve existing administrator access while removing legacy implicit roots;
-- additional Super Admins can be granted only by the Primary Super Admin.
UPDATE public.profiles SET role = 'ADMIN', is_super_admin = false
WHERE id <> '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid
  AND (role = 'SUPER_ADMIN' OR is_super_admin = true);
UPDATE public.admins SET is_root = false WHERE is_root = true;

INSERT INTO public.profiles (id, uid, firebase_id, email, display_name, role, account_type,
  is_super_admin, disabled, status, approval_status, email_verified, created_at_ms)
SELECT u.id, u.id::text, u.id::text, u.email,
  COALESCE(NULLIF(p.display_name, ''), NULLIF(u.raw_user_meta_data ->> 'display_name', ''), 'Bonface Masete (Muyuka)'),
  'SUPER_ADMIN', 'STAFF', true, false, 'active', 'approved', true,
  (extract(epoch from now()) * 1000)::bigint
FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
WHERE u.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid
ON CONFLICT (id) DO UPDATE SET role = 'SUPER_ADMIN', account_type = 'STAFF', is_super_admin = true,
  disabled = false, status = 'active', approval_status = 'approved',
  updated_at = now(), updated_at_ms = (extract(epoch from now()) * 1000)::bigint;

INSERT INTO public.admins (email, firebase_id, is_root, added_by)
SELECT lower(email), id::text, true, 'PRIMARY_SUPER_ADMIN_MIGRATION'
FROM auth.users WHERE id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid
ON CONFLICT (email) DO UPDATE SET firebase_id = EXCLUDED.firebase_id, is_root = true, updated_at = now();

COMMIT;
