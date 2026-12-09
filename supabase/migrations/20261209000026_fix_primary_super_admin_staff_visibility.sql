-- Restore full staff workspace access for the immutable primary administrator.
-- Root cause: is_primary_super_admin() recognized the fixed Auth UUID, but
-- is_staff()/is_admin()/has_permission() only delegated to is_super_admin(),
-- which also required a daily admin OTP. Consequently profiles_select exposed
-- only the primary admin's own profile when no OTP was present.
-- Preserve full-auth checks so restricted terminal staff sessions do not inherit
-- primary-administrator privileges.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_signed_in() AND (
    (public.current_user_role() = 'ADMIN' AND public.has_daily_admin_otp())
    OR public.current_user_role() IN ('MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN')
    OR public.is_super_admin()
    OR (public.is_primary_super_admin() AND public.is_full_auth())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_full_auth() AND (
    (public.current_user_role() = 'ADMIN' AND public.has_daily_admin_otp())
    OR public.current_user_role() IN ('MANAGER', 'SUPERVISOR')
    OR public.is_super_admin()
    OR public.is_primary_super_admin()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(
  required_perm text,
  required_level text DEFAULT 'view'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_role text;
  caller_level text;
  levels text[] := ARRAY['view', 'create', 'edit', 'delete', 'manage'];
BEGIN
  IF NOT public.is_staff() THEN RETURN false; END IF;
  IF public.is_super_admin()
     OR (public.is_primary_super_admin() AND public.is_full_auth()) THEN
    RETURN true;
  END IF;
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

COMMIT;
