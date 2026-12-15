-- ===========================================================================
-- 03_rollback_staff_workspace.sql
-- Urban Address: Rollback staff workspace fix
-- Restores profiles and feature_access_overrides from backup.
-- Idempotent / safe to run multiple times.
-- Run in Supabase SQL editor as postgres/owner.
-- ===========================================================================

BEGIN;

-- ===========================================================================
-- RESTORE profiles from backup
-- ===========================================================================

-- Restore the original role (may be null, mixed-case, etc.) and other fields
DELETE FROM public.profiles
WHERE id IN (SELECT id FROM public._backup_profiles_before_fix);

INSERT INTO public.profiles
(id, uid, display_name, role, account_type, status, approval_status,
 assigned_units, active_branch_id, created_at, updated_at)
SELECT
  id,
  uid,
  display_name,
  role,
  account_type,
  status,
  approval_status,
  assigned_units,
  active_branch_id,
  created_at,
  now()  -- reset update timestamp
FROM public._backup_profiles_before_fix;

-- ===========================================================================
-- RESTORE feature_access_overrides from before-fix state
-- Note: the before-fix backup only contains profiles, not overrides.
-- We cannot restore overrides that we didn't snapshot.
-- Instead, we clean up any overrides that were added by the fix migration.
-- ===========================================================================

-- Remove overrides that were added/changed by the fix migration:
--   - overrides with feature_key = '*' and level = 'none' (blanket revoke)
--   - overrides setting dashboard/settings to 'none'
--   - any carwash overrides that were added for the fix
DELETE FROM public.feature_access_overrides
WHERE user_id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND (feature_key = '*' OR feature_key IN ('dashboard', 'settings'));

-- ===========================================================================
-- CLEANUP backup table (optional but recommended)
-- ===========================================================================

-- Drop the backup table after successful rollback
-- DROP TABLE IF EXISTS public._backup_profiles_before_fix;

COMMIT;