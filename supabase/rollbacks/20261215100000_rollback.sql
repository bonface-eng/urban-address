-- ===========================================================================
-- ROLLBACK: 20261215100000_rollback.sql
-- Restore staff workspace sidebar fix data from backup tables
-- ===========================================================================
--
-- This rollback restores the profiles and feature_access_overrides rows
-- that were snapshotted before the fix migration ran. It is safe to run
-- multiple times (idempotent).
--
-- Identifiers: <RAHAB_UUID>, <RUTH_UUID>, <BARAKA_UUID>
-- must be replaced with the actual UUIDs from the diagnostic output.
-- ===========================================================================

BEGIN;

-- ===========================================================================
-- RESTORE profiles from backup
-- ===========================================================================
--
-- Restore the original role, assigned_units, and other profile fields
-- for the three target users from the snapshot taken before the fix.

DELETE FROM public.profiles
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

INSERT INTO public.profiles
(id, uid, display_name, role, account_type, status, approval_status,
 assigned_units, active_branch_id, created_at, updated_at)
SELECT id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at, updated_at
FROM public._backup_profiles_20261215
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- ===========================================================================
-- RESTORE feature_access_overrides from backup
-- ===========================================================================
--
-- Restore any per-user overrides that were removed by the fix migration.
-- Only rows that were backed up get restored.

DELETE FROM public.feature_access_overrides
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

INSERT INTO public.feature_access_overrides
id, user_id, feature_key, level, created_at, updated_at
SELECT id, user_id, feature_key, level, created_at, updated_at
FROM public._backup_feature_access_overrides_20261215
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- ===========================================================================
-- OPTIONAL: Clean up backup tables (restore to pre-migration state)
-- ===========================================================================
--
-- Uncomment the following if you want to remove the backup tables after
-- confirming the rollback worked. Otherwise leave them for auditing.

-- DROP TABLE IF EXISTS public._backup_profiles_20261215;
-- DROP TABLE IF EXISTS public._backup_feature_access_overrides_20261215;

COMMIT;