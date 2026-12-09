-- Apply the immutable primary administrator helper repair.
-- This migration is also recorded as 20261209000026 in supabase/migrations.
-- The original function bodies and exact rollback are in 09_rollback_instructions.sql.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.is_primary_super_admin()') IS NULL
     OR to_regprocedure('public.is_full_auth()') IS NULL
     OR to_regprocedure('public.is_staff()') IS NULL
     OR to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.has_permission(text,text)') IS NULL THEN
    RAISE EXCEPTION 'Expected Urban Address authorization helpers are missing; no changes made.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id='249ed576-5541-47f5-a6ca-fcfac34b376c'::uuid
                 AND role='SUPER_ADMIN' AND account_type='STAFF' AND status='active'
                 AND disabled=false AND approval_status='approved') THEN
    RAISE EXCEPTION 'Immutable primary administrator profile is not in the expected state; no changes made.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.is_signed_in() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=auth.uid() AND p.account_type='STAFF' AND p.status='active'
      AND COALESCE(p.disabled,false)=false AND p.approval_status IN ('approved','legacy')
      AND (
        (upper(p.role)='ADMIN' AND public.has_daily_admin_otp())
        OR upper(p.role) IN ('MANAGER','SUPERVISOR','CASHIER','STOREKEEPER','ATTENDANT','KITCHEN')
        OR (upper(p.role)='SUPER_ADMIN' AND public.is_super_admin())
        OR (public.is_primary_super_admin() AND public.is_full_auth())
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.is_full_auth() AND public.is_staff() AND (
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

-- Run the authenticated-claim checks from 08_post_repair_validation.sql with
-- the primary Auth identity. SQL Editor execution as postgres is not proof of
-- the authenticated policies and is not an end-to-end staff JWT test.
