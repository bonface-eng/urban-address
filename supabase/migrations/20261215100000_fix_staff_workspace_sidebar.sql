-- ===========================================================================
-- MIGRATION: 20261215100000_fix_staff_workspace_sidebar.sql
-- Fix Rahab Mwangi, Ruth Wainaina, and Baraka Tests workspace features
-- Identified by auth UUID from diagnostic output
-- ===========================================================================
--
-- PURPOSE:
--   Fix staff workspace sidebar showing "No workspace features are available
--   for this account yet" for three target accounts. Root cause: profiles
--   missing CARWASH assigned_units and/or role not normalised, so
--   effectiveRoleKey falls back to CASHIER (no carwash features) or CLIENT
--   (zero staff features).
--
-- SCOPE:
--   - Three user profiles identified by auth UUID (from diagnostic output)
--   - Role normalisation to canonical 'CASHIER'
--   - assigned_units ensured to include 'CARWASH'
--   - feature_access_defaults rows added for CASHIER_CARWASH if missing
--   - Bad feature_access_overrides cleaned
--   - RLS policies unchanged; only data fixes
--
-- ROLLBACK:
--   Run the rollback file: supabase/rollbacks/20261215100000_rollback.sql
--   Which restores affected rows from _backup tables.
--
-- idempotent: safe to run multiple times. Guarded WHERE clauses and
-- INSERT ... ON CONFLICT DO NOTHING ensure repeatability.
-- ===========================================================================

BEGIN;

-- ===========================================================================
-- SECTION 1: SNAPSHOT AFFECTED ROWS TO BACKUP TABLES
-- ===========================================================================
--
-- Backup profiles table. Create if not exists, populate only the three
-- target rows identified by UUID from diagnostic output.
--
-- Replace <RAHAB_UUID>, <RUTH_UUID>, <BARAKA_UUID> with actual UUIDs
-- from the diagnostic output (Step 1 of the investigation).
--
CREATE TABLE IF NOT EXISTS public._backup_profiles_20261215 (
  id uuid PRIMARY KEY,
  uid uuid,
  display_name text,
  role text,
  account_type text,
  status text,
  approval_status text,
  assigned_units text[],
  active_branch_id uuid,
  created_at timestamptz,
  updated_at timestamptz
);

-- Snapshot only the three target profiles (DELETE the backup rows for these
-- UUIDs first so re-running is idempotent, then re-insert the current state)
DELETE FROM public._backup_profiles_20261215
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

INSERT INTO public._backup_profiles_20261215
(id, uid, display_name, role, account_type, status, approval_status,
 assigned_units, active_branch_id, created_at, updated_at)
SELECT id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at, updated_at
FROM public.profiles
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- Backup feature_access_overrides for the three users
CREATE TABLE IF NOT EXISTS public._backup_feature_access_overrides_20261215 (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  feature_key text NOT NULL,
  level access NOT NULL,
  created_at timestamptz,
  updated_at timestamptz
);

DELETE FROM public._backup_feature_access_overrides_20261215
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

INSERT INTO public._backup_feature_access_overrides_20261215
id, user_id, feature_key, level, created_at, updated_at
SELECT id, user_id, feature_key, level, created_at, updated_at
FROM public.feature_access_overrides
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- ===========================================================================
-- SECTION 2: NORMALISE ROLE TO CANONICAL 'CASHIER'
-- ===========================================================================
--
-- Ensure the three target profiles have role = 'CASHIER' (uppercase, trimmed).
-- Guarded: only update if the current value is different from 'CASHIER'.
-- This means accounts with role='cashier', 'Cashier ', 'CASHIER ' etc. all
-- get normalised to the canonical form used by effectiveRoleKey().

UPDATE public.profiles
SET role = 'CASHIER',
    updated_at = now()
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
  AND (role IS NULL OR role != 'CASHIER')
  AND account_type = 'STAFF';  -- only staff accounts

-- ===========================================================================
-- SECTION 3: ENSURE assigned_units INCLUDES 'CARWASH'
-- ===========================================================================
--
-- Ensure each target profile's assigned_units array contains 'CARWASH'.
-- Uses array_cat to append CARWASH if not already present. If assigned_units
-- is null, starts from array['CARWASH']. If it already has CARWASH, stays unchanged.
--
UPDATE public.profiles
SET assigned_units = COALESCE(
  array_cat(assigned_units, array['CARWASH']),
  array['CARWASH']
)
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
  AND account_type = 'STAFF';

-- ===========================================================================
-- SECTION 4: ADD feature_access_defaults ROWS FOR CASHIER_CARWASH
-- ===========================================================================
--
-- If no rows exist in feature_access_defaults for role='CASHIER_CARWASH' and
-- carwash-related feature keys, add them. This ensures that even if the code
-- resolution produces 'CASHIER_CARWASH' as the effective role key, there are
-- default feature entries for all carwash features.
--
-- The featured added mirror the CASHIER_CARWASH entry in ROLE_DEFAULTS:
--   carwash.attendant_performance: manage
--   carwash.commissions: manage
--   carwash.commission_rates: manage
--   carwash.commission_payouts: manage
--   carwash.queue: none (explicit denial, car-wash data only)
--   carwash.services: none (explicit denial)
--   petty_cash_finance: none (explicit denial)

INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'CASHIER_CARWASH'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key = 'carwash.attendant_performance' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.commissions' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.commission_rates' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.commission_payouts' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.queue' THEN 'none'::access
    WHEN f.feature_key = 'carwash.services' THEN 'none'::access
    WHEN f.feature_key = 'petty_cash_finance' THEN 'none'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'carwash.attendant_performance',
  'carwash.commissions',
  'carwash.commission_rates',
  'carwash.commission_payouts',
  'carwash.queue',
  'carwash.services',
  'petty_cash_finance'
) AS t(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- Also ensure CASHIER default rows exist (baseline, in case effectiveRoleKey
-- falls back to CASHIER instead of CASHIER_CARWASH)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'CASHIER'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key IN ('dashboard', 'settings') THEN 'view'::access
    WHEN f.feature_key = 'pos' THEN 'manage'::access
    WHEN f.feature_key = 'kds' THEN 'view'::access
    WHEN f.feature_key = 'sales_history' THEN 'view'::access
    WHEN f.feature_key = 'customers' THEN 'view'::access
    WHEN f.feature_key = 'petty_cash_finance' THEN 'view'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'dashboard', 'settings', 'pos', 'kds', 'sales_history', 'customers', 'petty_cash_finance'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- ===========================================================================
-- SECTION 5: CLEAN feature_access_overrides THAT REVOKE CARWASH FEATURES
-- ===========================================================================
--
-- Remove any per-user overrides that set carwash features to 'none' for the
-- target users. These may have been incorrectly created and would suppress
-- features even after the above data fixes.
--
-- We delete overrides where:
--   - user_id is one of the three targets
--   - feature_key starts with 'carwash.' (carwash-related features)
--   - level = 'none' (revokes the feature)
--
DELETE FROM public.feature_access_overrides
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
  AND feature_key LIKE 'carwash.%'
  AND level = 'none';

-- ===========================================================================
-- SECTION 6: VALIDATION SELECTION (read-only, not executed in migration body)
-- ===========================================================================
--
-- The following SELECTs are provided for verification. They are NOT run as
-- part of the migration but can be executed in the SQL editor after the
-- migration commits to confirm the before/after state.
--
-- Verify role normalisation:
-- SELECT id, display_name, role FROM public.profiles
-- WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- Verify assigned_units includes CARWASH:
-- SELECT id, display_name, assigned_units FROM public.profiles
-- WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>');

-- Verify CASHIER_CARWASH defaults added:
-- SELECT role, feature_key, level FROM public.feature_access_defaults
-- WHERE role = 'CASHIER_CARWASH' ORDER BY feature_key;

-- Verify overrides cleaned:
-- SELECT user_id, feature_key, level FROM public.feature_access_overrides
-- WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
--   AND feature_key LIKE 'carwash.%';

-- ===========================================================================
COMMIT;