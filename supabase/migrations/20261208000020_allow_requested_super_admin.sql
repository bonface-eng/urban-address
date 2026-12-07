-- A Super Admin selection remains a request only. The account stays CLIENT-role
-- and pending until decide_staff_access grants the final authoritative role.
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
  IF normalized_role NOT IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN') THEN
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
