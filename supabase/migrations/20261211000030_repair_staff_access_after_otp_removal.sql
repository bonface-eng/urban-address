-- Keep staff authorization helpers independent from the removed daily OTP functions.
-- This forward repair also covers databases that already recorded migrations 26/27.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_type = 'STAFF'
      AND p.status = 'active'
      AND COALESCE(p.disabled, false) = false
      AND p.approval_status IN ('approved', 'legacy')
      AND (
        upper(p.role) = 'ADMIN'
        OR upper(p.role) IN ('MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN')
        OR (upper(p.role) = 'SUPER_ADMIN' AND public.is_super_admin())
        OR public.is_primary_super_admin()
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_staff() AND (
    public.current_user_role() IN ('ADMIN', 'MANAGER', 'SUPERVISOR')
    OR public.is_super_admin()
    OR public.is_primary_super_admin()
  );
$$;

COMMENT ON FUNCTION public.is_staff() IS
  'Allows active approved staff without removed OTP checks; primary super-admin identity is checked by auth UUID.';
COMMENT ON FUNCTION public.is_admin() IS
  'Allows active staff administrators and management roles without removed OTP checks.';

COMMIT;
