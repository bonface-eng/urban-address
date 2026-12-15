-- ===========================================================================
-- DRY-RUN SCRIPT: 20261215100000_dry_run.sql
-- Show before/after state for the staff workspace sidebar fix
-- Run in Supabase SQL editor (read-only, does not modify data)
-- Replace <RAHAB_UUID>, <RUTH_UUID>, <BARAKA_UUID> with actual UUIDs
-- ===========================================================================

-- These SELECT statements show the BEFORE state (current database state)
-- after which the migration logic would be applied. Run them first.

-- === BEFORE STATE: Profile role and assigned_units ===
SELECT
  id AS profile_id,
  display_name,
  role,
  assigned_units,
  account_type,
  status,
  approval_status
FROM public.profiles
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
ORDER BY lower(display_name);

-- === BEFORE STATE: feature_access_defaults for CASHIER/CASHIER_CARWASH ===
SELECT
  role,
  feature_key,
  level
FROM public.feature_access_defaults
WHERE role IN ('CASHIER', 'CASHIER_CARWASH')
ORDER BY role, feature_key;

-- === BEFORE STATE: feature_access_overrides for the three users ===
SELECT
  user_id,
  feature_key,
  level
FROM public.feature_access_overrides
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
ORDER BY user_id, feature_key;

-- === BEFORE STATE: profile-to-auth linkage ===
SELECT
  u.id AS auth_id,
  p.id AS profile_id,
  p.display_name,
  p.role,
  (u.id = p.id) AS id_matches_auth_to_profile
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
WHERE lower(p.display_name) IN ('rahab mwangi', 'ruth wainaina', (SELECT display_name FROM public.profiles WHERE id = '<BARAKA_UUID>'))
ORDER BY lower(p.display_name);

-- -------------------------------------------------------------------------
-- The following SELECT statements show the AFTER state that the migration
-- would produce. These are simulated; run the migration THEN re-run these
-- to confirm the actual after-state.
-- -------------------------------------------------------------------------

-- === AFTER STATE: Expected profile role and assigned_units ===
-- Expected: all three have role='CASHIER' and assigned_units includes 'CARWASH'
SELECT
  id AS profile_id,
  display_name,
  role,
  assigned_units AS assigned_units_after,
  account_type,
  status,
  approval_status
FROM public.profiles
WHERE id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
ORDER BY lower(display_name);

-- === AFTER STATE: CASHIER_CARWASH defaults should now exist ===
SELECT
  role,
  feature_key,
  level
FROM public.feature_access_defaults
WHERE role = 'CASHIER_CARWASH'
ORDER BY feature_key;

-- === AFTER STATE: carwash overrides set to 'none' should be removed ===
SELECT
  user_id,
  feature_key,
  level
FROM public.feature_access_overrides
WHERE user_id IN ('<RAHAB_UUID>', '<RUTH_UUID>', '<BARAKA_UUID>')
  AND feature_key LIKE 'carwash.%';
-- Expected: no rows returned (all carwash overrides with level='none' deleted)

-- === AFTER STATE: profile-to-auth linkage should still match ===
SELECT
  u.id AS auth_id,
  p.id AS profile_id,
  p.display_name,
  p.role,
  (u.id = p.id) AS id_matches
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
WHERE lower(p.display_name) IN ('rahab mwangi', 'ruth wainaina')
ORDER BY lower(p.display_name);

-- -------------------------------------------------------------------------
-- INSTRUCTIONS:
-- 1. Replace <RAHAB_UUID>, <RUTH_UUID>, <BARAKA_UUID> with actual UUIDs
-- 2. Run the "BEFORE STATE" SELECTs to capture current state
-- 3. Apply the migration: 20261215100000_fix_staff_workspace_sidebar.sql
--    (replace UUID placeholders in that file first, or run individual statements)
-- 4. Run the "AFTER STATE" SELECTs to verify the changes
-- 5. Or run the rollback: 20261215100000_rollback.sql to restore original state
-- -------------------------------------------------------------------------