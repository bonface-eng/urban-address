-- Classify new staff applications at profile creation, keep customer profiles
-- intact when an existing customer requests staff access, and audit the full
-- request atomically. No requested role grants authority before approval.
BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  normalized_email text := lower(trim(COALESCE(NEW.email, '')));
  resolved_name text := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(lower(trim(COALESCE(NEW.email, ''))), '@', 1),
    'Urban Member'
  );
  primary_user boolean := NEW.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid;
  staff_request boolean := COALESCE(NEW.raw_user_meta_data ->> 'registration_type', '') = 'staff_access_request';
  requested_role_value text := upper(trim(COALESCE(NEW.raw_user_meta_data ->> 'requested_role', '')));
  requested_units_value text[] := '{}'::text[];
  previous_registration_guard text;
BEGIN
  IF staff_request THEN
    IF requested_role_value NOT IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN') THEN
      RAISE EXCEPTION 'Invalid staff registration request role.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(COALESCE(NEW.raw_user_meta_data -> 'requested_units', '[]'::jsonb)) <> 'array' THEN
      RAISE EXCEPTION 'Invalid staff registration request units.' USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(array_agg(DISTINCT upper(trim(unit)) ORDER BY upper(trim(unit))), '{}'::text[])
      INTO requested_units_value
    FROM jsonb_array_elements_text(COALESCE(NEW.raw_user_meta_data -> 'requested_units', '[]'::jsonb)) AS units(unit);
    IF cardinality(requested_units_value) = 0 OR EXISTS (
      SELECT 1 FROM unnest(requested_units_value) AS units(unit)
      WHERE unit NOT IN ('LOUNGE', 'STORE', 'CARWASH')
    ) THEN
      RAISE EXCEPTION 'Select at least one valid staff registration unit.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF staff_request THEN
    previous_registration_guard := current_setting('app.staff_signup_trigger', true);
    PERFORM set_config('app.staff_signup_trigger', 'true', true);
  END IF;
  INSERT INTO public.profiles (
    id, uid, firebase_id, email, display_name, role, account_type,
    is_super_admin, disabled, status, approval_status, requested_role,
    requested_units, phone_number, email_verified, created_at_ms
  ) VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_app_meta_data ->> 'firebase_uid', ''), NEW.id::text),
    COALESCE(NULLIF(NEW.raw_app_meta_data ->> 'firebase_uid', ''), NEW.id::text),
    normalized_email,
    resolved_name,
    CASE WHEN primary_user THEN 'SUPER_ADMIN' ELSE 'CLIENT' END,
    CASE WHEN primary_user OR staff_request THEN 'STAFF' ELSE 'CLIENT' END,
    primary_user,
    false,
    'active',
    CASE WHEN primary_user OR NOT staff_request THEN 'approved' ELSE 'pending' END,
    CASE WHEN staff_request THEN requested_role_value ELSE NULL END,
    requested_units_value,
    CASE WHEN staff_request THEN NULLIF(trim(NEW.raw_user_meta_data ->> 'phone_number'), '') ELSE NULL END,
    NEW.email_confirmed_at IS NOT NULL,
    (extract(epoch from COALESCE(NEW.created_at, now())) * 1000)::bigint
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    role = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'SUPER_ADMIN' ELSE public.profiles.role END,
    account_type = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'STAFF' ELSE public.profiles.account_type END,
    is_super_admin = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN true ELSE public.profiles.is_super_admin END,
    approval_status = CASE WHEN public.profiles.id = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN 'approved' ELSE public.profiles.approval_status END,
    email_verified = EXCLUDED.email_verified,
    updated_at = now();

  IF staff_request THEN
    PERFORM set_config('app.staff_signup_trigger', COALESCE(previous_registration_guard, ''), true);
    INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
    VALUES (
      NEW.id, NEW.id, 'REQUESTED', '{}',
      jsonb_build_object(
        'full_name', resolved_name,
        'email', normalized_email,
        'phone_number', NULLIF(trim(NEW.raw_user_meta_data ->> 'phone_number'), ''),
        'requested_role', requested_role_value,
        'requested_units', requested_units_value,
        'approval_status', 'pending',
        'submitted_at', now(),
        'user_id', NEW.id
      ),
      'staff'
    );
  END IF;
  RETURN NEW;
END;
$$;

-- Allow the trusted Auth trigger to insert only a pending staff application.
-- All direct profile insertions by a user still resolve to an ordinary client.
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

  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL AND NEW.id = auth.uid()
    AND current_setting('app.staff_signup_trigger', true) IS DISTINCT FROM 'true' THEN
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

CREATE OR REPLACE FUNCTION public.request_staff_access(requested_role text, requested_units text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  actor uuid := auth.uid();
  normalized_role text := upper(trim(COALESCE(requested_role, '')));
  safe_units text[] := COALESCE(requested_units, '{}');
  old_state jsonb;
  applicant public.profiles%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF actor = '249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid THEN
    RAISE EXCEPTION 'Primary Super Admin does not need staff approval.';
  END IF;
  IF normalized_role NOT IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN') THEN
    RAISE EXCEPTION 'Select a valid staff role.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(safe_units) AS requested_unit(unit)
    WHERE requested_unit.unit NOT IN ('LOUNGE', 'STORE', 'CARWASH')
  ) THEN
    RAISE EXCEPTION 'Select valid business units.';
  END IF;
  safe_units := ARRAY(
    SELECT DISTINCT requested_unit.unit FROM unnest(safe_units) AS requested_unit(unit)
    ORDER BY requested_unit.unit
  );
  IF cardinality(safe_units) = 0 THEN RAISE EXCEPTION 'Select at least one business unit.'; END IF;

  SELECT * INTO applicant FROM public.profiles WHERE id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile is missing.'; END IF;
  IF applicant.status IN ('suspended', 'deactivated', 'deleted') OR applicant.disabled THEN
    RAISE EXCEPTION 'This account is not eligible to request staff access.';
  END IF;
  IF applicant.account_type = 'STAFF' AND applicant.approval_status = 'pending' THEN
    RAISE EXCEPTION 'A staff access request is already awaiting review.';
  END IF;
  IF applicant.role <> 'CLIENT' AND applicant.approval_status IN ('approved', 'legacy') THEN
    RAISE EXCEPTION 'This account already has active staff access.';
  END IF;

  old_state := jsonb_build_object(
    'role', applicant.role,
    'account_type', applicant.account_type,
    'approval_status', applicant.approval_status,
    'status', applicant.status,
    'assigned_units', applicant.assigned_units
  );

  PERFORM set_config('app.staff_approval_rpc', 'true', true);
  UPDATE public.profiles SET role = 'CLIENT', account_type = 'STAFF', is_super_admin = false,
    approval_status = 'pending', requested_role = normalized_role,
    requested_units = safe_units, assigned_units = '{}',
    approval_requested_at = now(), approved_at = NULL, approved_by = NULL,
    rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL,
    updated_at = now(), updated_at_ms = (extract(epoch from now()) * 1000)::bigint
  WHERE id = actor;

  INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
  VALUES (
    actor, actor, 'REQUESTED', old_state,
    jsonb_build_object(
      'full_name', applicant.display_name,
      'email', applicant.email,
      'phone_number', applicant.phone_number,
      'requested_role', normalized_role,
      'requested_units', safe_units,
      'approval_status', 'pending',
      'submitted_at', now(),
      'user_id', actor
    ),
    'staff'
  );
  RETURN jsonb_build_object('ok', true, 'approval_status', 'pending');
END;
$$;

REVOKE ALL ON FUNCTION public.request_staff_access(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_staff_access(text, text[]) TO authenticated;

-- Recover Auth users created by earlier signup attempts whose Auth metadata
-- records a staff request but whose profile trigger created them as CLIENT.
-- Classification is based only on immutable Auth user ID plus the server
-- supplied registration marker; ordinary customer profiles are untouched.
WITH applicants AS (
  SELECT
    u.id,
    u.email,
    u.created_at,
    p.display_name,
    p.role AS previous_role,
    p.account_type AS previous_account_type,
    upper(trim(COALESCE(u.raw_user_meta_data ->> 'requested_role', ''))) AS requested_role,
    NULLIF(trim(u.raw_user_meta_data ->> 'phone_number'), '') AS phone_number,
    ARRAY(
      SELECT DISTINCT upper(trim(unit))
      FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(u.raw_user_meta_data -> 'requested_units') = 'array'
          THEN u.raw_user_meta_data -> 'requested_units' ELSE '[]'::jsonb END
      ) AS requested_unit(unit)
      WHERE trim(unit) <> ''
      ORDER BY upper(trim(unit))
    ) AS requested_units
  FROM auth.users u
  JOIN public.profiles p ON p.id = u.id
  WHERE u.raw_user_meta_data ->> 'registration_type' = 'staff_access_request'
    AND p.role = 'CLIENT'
    AND p.account_type = 'CLIENT'
), eligible AS (
  SELECT * FROM applicants a
  WHERE a.requested_role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN')
    AND cardinality(a.requested_units) > 0
    AND NOT EXISTS (
      SELECT 1 FROM unnest(a.requested_units) AS requested_unit(unit)
      WHERE requested_unit.unit NOT IN ('LOUNGE', 'STORE', 'CARWASH')
    )
), recovered AS (
  UPDATE public.profiles p
  SET role = 'CLIENT', account_type = 'STAFF', is_super_admin = false,
      approval_status = 'pending', requested_role = e.requested_role,
      requested_units = e.requested_units, assigned_units = '{}',
      phone_number = COALESCE(e.phone_number, p.phone_number),
      approval_requested_at = COALESCE(e.created_at, now()),
      approved_at = NULL, approved_by = NULL, rejected_at = NULL,
      rejected_by = NULL, rejection_reason = NULL
  FROM eligible e
  WHERE p.id = e.id AND p.role = 'CLIENT' AND p.account_type = 'CLIENT'
  RETURNING p.id
)
INSERT INTO public.staff_account_audit(actor_user_id, target_user_id, action, previous_state, new_state, module)
SELECT
  r.id,
  r.id,
  'REQUESTED',
  jsonb_build_object('role', e.previous_role, 'account_type', e.previous_account_type),
  jsonb_build_object(
    'full_name', e.display_name,
    'email', e.email,
    'phone_number', e.phone_number,
    'requested_role', e.requested_role,
    'requested_units', e.requested_units,
    'approval_status', 'pending',
    'submitted_at', COALESCE(e.created_at, now()),
    'user_id', r.id,
    'recovered_from_auth_metadata', true
  ),
  'staff'
FROM recovered r
JOIN eligible e ON e.id = r.id;

COMMIT;
