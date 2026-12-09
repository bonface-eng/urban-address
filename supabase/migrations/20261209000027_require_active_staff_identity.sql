-- Require the live Auth identity to map to an active, approved staff profile
-- before staff RLS helpers authorize requests. Retain terminal-session support;
-- full-auth checks remain required for admin and primary-admin authority.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_signed_in() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=auth.uid()
      AND p.account_type='STAFF'
      AND p.status='active'
      AND COALESCE(p.disabled,false)=false
      AND p.approval_status IN ('approved','legacy')
      AND (
        (upper(p.role)='ADMIN' AND public.has_daily_admin_otp())
        OR upper(p.role) IN ('MANAGER','SUPERVISOR','CASHIER','STOREKEEPER','ATTENDANT','KITCHEN')
        OR (upper(p.role)='SUPER_ADMIN' AND public.is_super_admin())
        OR (public.is_primary_super_admin() AND public.is_full_auth())
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_full_auth() AND public.is_staff() AND (
    (public.current_user_role()='ADMIN' AND public.has_daily_admin_otp())
    OR public.current_user_role() IN ('MANAGER','SUPERVISOR')
    OR public.is_super_admin()
    OR public.is_primary_super_admin()
  );
$$;

COMMIT;
