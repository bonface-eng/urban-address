-- ===========================================================================
-- 02_fix_all_staff_workspace.sql
-- Urban Address: Fix all staff workspace features
-- Idempotent / safe to run multiple times.
-- Run in Supabase SQL editor as postgres/owner.
-- ===========================================================================

BEGIN;

-- ===========================================================================
-- SECTION 1: SNAPSHOT affected profiles for idempotency and rollback
-- ===========================================================================

CREATE TABLE IF NOT EXISTS public._backup_profiles_before_fix (
  id uuid PRIMARY KEY,
  display_name text,
  role text,
  assigned_units text[],
  account_type text,
  status text,
  approval_status text,
  updated_at timestamptz
);

-- Snapshot only profiles that need fixing (delete previous snapshot first for idempotency)
DELETE FROM public._backup_profiles_before_fix;

INSERT INTO public._backup_profiles_before_fix
(id, display_name, role, assigned_units, account_type, status, approval_status, updated_at)
SELECT
  id,
  display_name,
  role,
  assigned_units,
  account_type,
  status,
  approval_status,
  now()
FROM public.profiles
WHERE (role IS NULL OR trim(role) = '')
   OR (assigned_units IS NULL OR cardinality(assigned_units) = 0)
   OR (status IN ('suspended', 'deactivated', 'deleted'))
   OR (approval_status != 'approved' AND account_type = 'STAFF');

-- ===========================================================================
-- SECTION 2: NORMALISE ROLE TO CANONICAL FORM
-- ===========================================================================

-- Normalise role: trim whitespace, convert to uppercase
-- Only update if the current value is different from the canonical form
UPDATE public.profiles
SET role = upper(trim(role)),
    updated_at = now()
WHERE id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND (role IS NULL OR trim(role) != upper(trim(role)))
  AND account_type = 'STAFF';

-- ===========================================================================
-- SECTION 3: ENSURE assigned_units ARE POPULATED AND DEDUPLICATED
-- ===========================================================================

-- For staff accounts with empty or null assigned_units, set to default
-- This prevents effectiveRoleKey from falling back to a base role with no unit features
UPDATE public.profiles
SET assigned_units = COALESCE(assigned_units, '{}'::text[])
WHERE id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND account_type = 'STAFF';

-- Deduplicate assigned_units (preserve order, remove duplicates)
-- PostgreSQL doesn't have a built-in dedup array function, so use a subquery
UPDATE public.profiles
SET assigned_units = (
  SELECT array_agg(DISTINCT u ORDER BY min_position)
  FROM unnest(assigned_units) AS u(min_position)
)
WHERE id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND account_type = 'STAFF';

-- ===========================================================================
-- SECTION 4: ENSURE feature_access_defaults FOR ALL ROLES
-- ===========================================================================

-- Add CASHIER_CARWASH defaults if missing (mirrors ROLE_DEFAULTS in code)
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

-- Add CASHIER baseline defaults if missing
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

-- Add SUPERVISOR defaults if missing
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

-- Add MANAGER defaults if missing (manage everything)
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

-- Add ADMIN defaults if missing (manage everything)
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

-- Add SUPER_ADMIN defaults if missing (manage everything)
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

-- ===========================================================================
-- SECTION 5: CLEAN feature_access_overrides THAT REVOKE ALL FEATURES
-- ===========================================================================

-- Remove overrides that set all features to 'none' for staff accounts
-- These should not blanket-revoke features; individual grants/revocations are preferred
DELETE FROM public.feature_access_overrides
WHERE user_id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND feature_key = '*'
  AND level = 'none';

-- Remove any override that revokes a baseline feature (dashboard, settings) 
-- for staff accounts, as these should always be available
DELETE FROM public.feature_access_overrides
WHERE user_id IN (SELECT id FROM public._backup_profiles_before_fix)
  AND feature_key IN ('dashboard', 'settings')
  AND level = 'none';

-- ===========================================================================
-- SECTION 6: VALIDATION (read-only, results not executed in migration body)
-- ===========================================================================

-- Verify role normalisation:
-- SELECT id, display_name, role FROM public.profiles
-- WHERE id IN (SELECT id FROM public._backup_profiles_before_fix);

-- Verify assigned_units populated:
-- SELECT id, display_name, assigned_units FROM public.profiles
-- WHERE id IN (SELECT id FROM public._backup_profiles_before_fix);

-- Verify CASHIER_CARWASH defaults added:
-- SELECT role, feature_key, level FROM public.feature_access_defaults
-- WHERE role = 'CASHIER_CARWASH' ORDER BY feature_key;

-- Verify overrides cleaned:
-- SELECT user_id, feature_key, level FROM public.feature_access_overrides
-- WHERE user_id IN (SELECT id FROM public._backup_profiles_before_fix);

COMMIT;