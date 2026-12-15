-- ===========================================================================
-- FORWARD REPAIR: urban-address-staff-workspace-forward-repair.sql
-- Safe, idempotent forward repair of staff workspace permissions.
-- Does NOT delete/recreate profiles, does NOT modify auth.users,
-- does NOT change statuses/approvals, does NOT blindly remove overrides.
-- Uses conflict-aware upserts. Idempotent. Includes pre/post audit.
-- Run in Supabase SQL editor as postgres/owner.
-- ===========================================================================

-- ===========================================================================
-- PRE-REPAIR AUDIT (read-only, results captured before any changes)
-- ===========================================================================

-- Capture current state of problematic profiles for administrator review
SELECT
  p.id AS profile_id,
  p.display_name,
  upper(trim(p.role)) AS role_normalised,
  p.role AS role_raw,
  p.assigned_units AS assigned_units_raw,
  cardinality(p.assigned_units) AS unit_count,
  lower(p.status) AS status,
  lower(p.approval_status) AS approval_status,
  p.account_type,
  CASE
    WHEN p.role IS NULL OR trim(p.role) = '' THEN 'null_or_empty_role'
    WHEN trim(p.role) != upper(trim(p.role)) THEN 'role_case_whitespace_mismatch'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
             OR NOT (p.assigned_units && array['CARWASH'])) THEN 'missing_CARWASH_in_assigned_units'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND EXISTS (
       SELECT 1 FROM public.feature_access_overrides o
       WHERE o.user_id = p.id
         AND o.feature_key LIKE 'carwash.%'
         AND o.level = 'none') THEN 'overrides_revoking_carwash_features'
    ELSE 'no_issue' END AS issue_flag
INTO TEMP _repair_issue_profiles
FROM public.profiles p
WHERE p.account_type = 'STAFF'
GROUP BY p.id, p.display_name, p.role, p.assigned_units, p.status, p.approval_status
HAVING CASE
  WHEN p.role IS NULL OR trim(p.role) = '' THEN 'null_or_empty_role'
  WHEN trim(p.role) != upper(trim(p.role)) THEN 'role_case_whitespace_mismatch'
  WHEN upper(trim(p.role)) = 'CASHIER'
       AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
           OR NOT (p.assigned_units && array['CARWASH'])) THEN 'missing_CARWASH_in_assigned_units'
  WHEN upper(trim(p.role)) = 'CASHIER'
       AND EXISTS (
     SELECT 1 FROM public.feature_access_overrides o
     WHERE o.user_id = p.id
       AND o.feature_key LIKE 'carwash.%'
       AND o.level = 'none') THEN 'overrides_revoking_carwash_features'
  ELSE 'no_issue' END != 'no_issue';

-- Capture current feature_access_defaults coverage
SELECT
  upper(coalesce(d.role, '(null)')) AS role,
  count(d.feature_key) AS feature_key_count
INTO TEMP _repair_defaults_coverage
FROM public.feature_access_defaults d
GROUP BY 1;

-- Capture current carwash overrides that revoke features for active/approved staff
SELECT
  o.user_id,
  upper(coalesce(p.display_name, '(null)')) AS staff_name,
  o.feature_key,
  o.level
INTO TEMP _repair_carwash_overrides
FROM public.feature_access_overrides o
JOIN public.profiles p ON p.id = o.user_id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND o.feature_key LIKE 'carwash.%'
  AND o.level = 'none';

-- === REPORT FOR ADMINISTRATOR REVIEW ===
-- Accounts with invalid roles that cannot be automatically normalised
SELECT
  id AS profile_id,
  display_name,
  role AS current_role,
  'Role not in supported enum: ' || role AS recommendation
FROM public.profiles
WHERE account_type = 'STAFF'
  AND lower(status) = 'active'
  AND lower(approval_status) = 'approved'
  AND upper(role) NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN')
  AND role IS NOT NULL;

-- Accounts where overrides revoke baseline features (dashboard, settings) 
-- for active/approved staff - these should NOT be automatically removed
SELECT
  user_id AS profile_id,
  staff_name,
  feature_key,
  level,
  'Override revokes baseline feature - review before removing' AS recommendation
FROM public.feature_access_overrides
WHERE feature_key IN ('dashboard', 'settings')
  AND level = 'none'
  AND user_id IN (SELECT user_id FROM _repair_carwash_overrides);

-- ===========================================================================
-- FORWARD REPAIR SECTIONS (idempotent, conflict-aware upserts)
-- ===========================================================================

-- Section 1: Normalise role to canonical uppercase-trimmed form
-- Only updates rows where the role is actually different from the canonical form
UPDATE public.profiles
SET role = upper(trim(role)),
    updated_at = now()
WHERE id IN (SELECT id FROM _repair_issue_profiles)
  AND (role IS NULL OR trim(role) != upper(trim(role)))
  AND account_type = 'STAFF';

-- Section 2: Ensure assigned_units includes 'CARWASH' for CASHIER profiles
-- For CASHIER profiles missing CARWASH, append CARWASH to the array.
-- Preserves existing units and deduplicates.
UPDATE public.profiles
SET assigned_units = (
  SELECT array_agg(DISTINCT u ORDER BY u)
  FROM unnest(COALESCE(assigned_units, '{}'::text[])) AS u
  WHERE u != 'CARWASH'
    OR (u = 'CARWASH' AND array_position(array_agg(DISTINCT u ORDER BY u), 'CARWASH') IS NOT NULL)
  INTO STRICT CARWASH_FIX.assigned_units_new
)
FROM (SELECT id, assigned_units FROM public.profiles WHERE id IN (SELECT id FROM _repair_issue_profiles) AND upper(trim(role)) = 'CASHIER') AS CARWASH_FIX
WHERE public.profiles.id = CARWASH_FIX.id
  AND account_type = 'STAFF';

-- Simpler approach: use array_cat to append CARWASH if not present, then deduplicate
UPDATE public.profiles
SET assigned_units = (
  SELECT array_agg(DISTINCT u ORDER BY u)
  FROM unnest(
    COALESCE(assigned_units, '{}'::text[]) || array['CARWASH']
  ) AS u
)
WHERE id IN (SELECT id FROM _repair_issue_profiles)
  AND upper(trim(role)) = 'CASHIER'
  AND account_type = 'STAFF';

-- Section 3: Add missing feature_access_defaults rows for all role keys
-- CASHIER_CARWASH defaults (carwash features)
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

-- CASHIER baseline defaults (core workspace features)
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

-- SUPERVISOR defaults (if missing)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'SUPERVISOR'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key = 'inventory' THEN 'manage'::access
    WHEN f.feature_key = 'customers' THEN 'manage'::access
    WHEN f.feature_key = 'all_reports' THEN 'manage'::access
    WHEN f.feature_key = 'staff_registry' THEN 'view'::access
    WHEN f.feature_key = 'inventory.cost_prices' THEN 'view'::access
    WHEN f.feature_key = 'kds' THEN 'view'::access
    WHEN f.feature_key = 'dashboard' THEN 'view'::access
    WHEN f.feature_key = 'settings' THEN 'view'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'inventory', 'customers', 'all_reports', 'staff_registry',
  'inventory.cost_prices', 'kds', 'dashboard', 'settings'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- MANAGER defaults (if missing - manage everything)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'MANAGER'::text AS role,
  f.feature_key,
  'manage'::access AS level
FROM (VALUES
  'dashboard', 'settings', 'inventory', 'inventory.cost_prices', 'services',
  'suppliers', 'pos', 'kds', 'sales_history', 'customers',
  'all_reports', 'staff_registry', 'branches', 'documents',
  'support', 'help', 'live_audio', 'intelligence', 'access_matrix',
  'admin.action_log', 'app_releases', 'assets', 'digital_menu',
  'email', 'telegram', 'documents', 'system_health', 'system_errors'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- ADMIN defaults (if missing - manage everything)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'ADMIN'::text AS role,
  f.feature_key,
  'manage'::access AS level
FROM (VALUES
  'dashboard', 'settings', 'inventory', 'inventory.cost_prices', 'services',
  'suppliers', 'pos', 'kds', 'sales_history', 'customers',
  'all_reports', 'staff_registry', 'branches', 'documents',
  'support', 'help', 'live_audio', 'intelligence', 'access_matrix',
  'admin.action_log', 'app_releases', 'assets', 'digital_menu',
  'email', 'telegram', 'system_health', 'system_errors'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- SUPER_ADMIN defaults (if missing - manage everything)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'SUPER_ADMIN'::text AS role,
  f.feature_key,
  'manage'::access AS level
FROM (VALUES
  'dashboard', 'settings', 'inventory', 'inventory.cost_prices', 'services',
  'suppliers', 'pos', 'kds', 'sales_history', 'customers',
  'all_reports', 'staff_registry', 'branches', 'documents',
  'support', 'help', 'live_audio', 'intelligence', 'access_matrix',
  'admin.action_log', 'app_releases', 'assets', 'digital_menu',
  'email', 'telegram', 'system_health', 'system_errors'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- STOREKEEPER defaults (if missing)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'STOREKEEPER'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key = 'inventory' THEN 'manage'::access
    WHEN f.feature_key = 'inventory.cost_prices' THEN 'manage'::access
    WHEN f.feature_key = 'suppliers' THEN 'manage'::access
    WHEN f.feature_key = 'dashboard' THEN 'view'::access
    WHEN f.feature_key = 'settings' THEN 'view'::access
    WHEN f.feature_key = 'pos' THEN 'manage'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'inventory', 'inventory.cost_prices', 'suppliers', 'dashboard', 'settings', 'pos'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- ATTENDANT defaults (if missing)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'ATTENDANT'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key = 'dashboard' THEN 'view'::access
    WHEN f.feature_key = 'settings' THEN 'view'::access
    WHEN f.feature_key = 'carwash.queue' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.attendant_performance' THEN 'manage'::access
    WHEN f.feature_key = 'carwash.commissions' THEN 'view'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'dashboard', 'settings', 'carwash.queue', 'carwash.attendant_performance',
  'carwash.commissions'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- KITCHEN defaults (if missing)
INSERT INTO public.feature_access_defaults (role, feature_key, level)
SELECT
  'KITCHEN'::text AS role,
  f.feature_key,
  CASE
    WHEN f.feature_key = 'settings' THEN 'view'::access
    WHEN f.feature_key = 'kds' THEN 'manage'::access
    ELSE 'none'::access
  END AS level
FROM (VALUES
  'settings', 'kds'
) AS f(feature_key)
ON CONFLICT (role, feature_key) DO NOTHING;

-- CLIENT defaults (if missing - nothing, CLIENT has no staff features)
-- Intentionally skipped: CLIENT should have zero staff workspace features

-- ===========================================================================
-- Section 4: Do NOT blindly remove overrides.
-- Instead, report overrides that revoke baseline features for administrator review.
-- The actual removal of ill-considered overrides is an administrative decision.
-- ===========================================================================

-- Note: No DELETE from feature_access_overrides here.
-- The _repair_carwash_overrides temp table already captures which overrides
-- revoke carwash features for active/approved CASHIER+CARWASH accounts.
-- Administrators should review these and decide whether to remove them.

-- ===========================================================================
-- POST-REPAIR AUDIT (read-only, shows after-repair state)
-- ===========================================================================

-- Verify role normalisation
SELECT
  id AS profile_id,
  display_name,
  role AS role_after_repair
INTO TEMP _repair_role_normalisation
FROM public.profiles
WHERE id IN (SELECT id FROM _repair_issue_profiles);

-- Verify assigned_units now include CARWASH for CASHIER profiles
SELECT
  id AS profile_id,
  display_name,
  assigned_units AS assigned_units_after_repair
INTO TEMP _repair_assigned_units
FROM public.profiles
WHERE id IN (SELECT id FROM _repair_issue_profiles)
  AND upper(trim(role)) = 'CASHIER';

-- Verify CASHIER_CARWASH defaults are now present
SELECT
  role,
  count(*) AS carwash_defaults_count
INTO TEMP _repair_defaults_verify
FROM public.feature_access_defaults
WHERE role = 'CASHIER_CARWASH'
GROUP BY role;

-- === POST-REPAIR SUMMARY ===
-- Accounts that still have issues after repair (should be reviewed by admin)
SELECT
  p.id AS profile_id,
  p.display_name,
  upper(trim(p.role)) AS role_after_repair,
  p.assigned_units AS assigned_units_after_repair,
  CASE
    WHEN p.role IS NULL OR trim(p.role) = '' THEN 'still_null_or_empty_role'
    WHEN trim(p.role) != upper(trim(p.role)) THEN 'still_role_case_whitespace_mismatch'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
             OR NOT (p.assigned_units && array['CARWASH'])) THEN 'still_missing_CARWASH_in_assigned_units'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND EXISTS (
       SELECT 1 FROM public.feature_access_overrides o
       WHERE o.user_id = p.id
         AND o.feature_key LIKE 'carwash.%'
         AND o.level = 'none') THEN 'still_has_carwash_revoke_override'
    ELSE 'no_issue_after_repair' END AS still_has_issue
FROM public.profiles p
WHERE p.id IN (SELECT id FROM _repair_issue_profiles)
  AND p.account_type = 'STAFF'
ORDER BY lower(p.display_name);

-- ===========================================================================
-- CLEANUP (optional - uncomment to remove temp tables after verification)
-- ===========================================================================
-- DROP TABLE IF EXISTS _repair_issue_profiles;
-- DROP TABLE IF EXISTS _repair_defaults_coverage;
-- DROP TABLE IF EXISTS _repair_carwash_overrides;
-- DROP TABLE IF EXISTS _repair_role_normalisation;
-- DROP TABLE IF EXISTS _repair_assigned_units;
-- DROP TABLE IF EXISTS _repair_defaults_verify;

-- ===========================================================================
COMMIT;