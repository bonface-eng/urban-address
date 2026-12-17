-- Align the database stock-protection helper with the application's
-- explicit primary-super-administrator identity.
--
-- The primary administrator is intentionally recognized by
-- public.is_primary_super_admin() even when their legacy profiles.role remains
-- ADMIN and profiles.is_super_admin is false. The previous helper omitted this
-- identity check and required a daily OTP plus an admins-table email match,
-- causing legitimate primary-admin stock increases to be rejected.
--
-- Preserve the existing full-auth requirement (terminal staff sessions remain
-- excluded) and preserve daily OTP + admins-table verification for every other
-- super-administrator.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_full_auth()
    AND (
      public.is_primary_super_admin()
      OR (
        public.has_daily_admin_otp()
        AND EXISTS (
          SELECT 1
          FROM public.admins
          WHERE lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
        )
      )
    );
$$;

COMMENT ON FUNCTION public.is_super_admin() IS
  'Recognizes the configured primary super-administrator explicitly; other super-administrators must retain daily OTP verification and an admins-table email match. Terminal staff sessions remain excluded by is_full_auth().';

COMMIT;
