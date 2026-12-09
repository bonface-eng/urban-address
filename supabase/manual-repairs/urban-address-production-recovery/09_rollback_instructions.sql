-- Roll back only migration 20261209000027, retaining migration 26's
-- primary-administrator roster fix. This restores the helper definitions from
-- migration 26. Do not run to roll back vehicle migration 25; use its Section F.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.is_signed_in() AND (
    (public.current_user_role()='ADMIN' AND public.has_daily_admin_otp())
    OR public.current_user_role() IN ('MANAGER','SUPERVISOR','CASHIER','STOREKEEPER','ATTENDANT','KITCHEN')
    OR public.is_super_admin()
    OR (public.is_primary_super_admin() AND public.is_full_auth())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.is_full_auth() AND (
    (public.current_user_role()='ADMIN' AND public.has_daily_admin_otp())
    OR public.current_user_role() IN ('MANAGER','SUPERVISOR')
    OR public.is_super_admin()
    OR public.is_primary_super_admin()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(required_perm text, required_level text DEFAULT 'view')
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,auth AS $$
DECLARE caller_role text; caller_level text;
        levels text[] := ARRAY['view','create','edit','delete','manage'];
BEGIN
  IF NOT public.is_staff() THEN RETURN false; END IF;
  IF public.is_super_admin() OR (public.is_primary_super_admin() AND public.is_full_auth()) THEN RETURN true; END IF;
  caller_role := public.current_user_role();
  IF caller_role='ADMIN' THEN RETURN required_perm NOT IN ('system.errors','users.manage_admins'); END IF;
  SELECT access_level INTO caller_level FROM public.role_permissions
  WHERE role_id=caller_role AND permission_id=required_perm;
  IF caller_level IS NULL THEN RETURN false; END IF;
  RETURN array_position(levels,caller_level) >= array_position(levels,required_level);
END;
$$;

COMMIT;

-- Migration 26 is the primary-admin visibility repair. Rolling it back requires
-- an explicit operational decision because it recreates the verified defect:
-- SUPER_ADMIN is not included by is_staff unless the daily OTP predicate passes.
-- Preserve the current function definitions before any such rollback.
