-- ===========================================================================
-- 01_audit_all_staff.sql
-- Urban Address: Audit all staff profiles and feature access
-- Run in Supabase SQL editor as postgres/owner
-- ===========================================================================

-- === GLOBAL SUMMARY ===
SELECT
  (SELECT count(*) FROM auth.users) AS auth_users,
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_without_profile,
  (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profile_without_auth;

-- === STAFF ROLE DISTRIBUTION ===
SELECT
  upper(coalesce(role, '(null)')) AS role,
  upper(coalesce(account_type, '(null)')) AS account_type,
  lower(coalesce(status, '(null)')) AS status,
  lower(coalesce(approval_status, '(null)')) AS approval_status,
  cardinality(assigned_units) AS assigned_unit_count,
  count(*) AS profile_count
FROM public.profiles
GROUP BY 1, 2, 3, 4, 5
ORDER BY 1, 2, 3, 4, 5;

-- === PROFILES WITH POTENTIAL ISSUES ===
-- 1. Null or empty role
SELECT
  id,
  display_name,
  role,
  account_type,
  status,
  approval_status,
  assigned_units
FROM public.profiles
WHERE role IS NULL OR trim(role) = '';

-- 2. Unknown/unsupported roles (not CLIENT, SUPER_ADMIN, ADMIN, MANAGER, SUPERVISOR, CASHIER, STOREKEEPER, ATTENDANT, KITCHEN)
SELECT
  id,
  display_name,
  role,
  account_type
FROM public.profiles
WHERE role IS NOT NULL
  AND upper(role) NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN');

-- 3. Staff accounts with no assigned units
SELECT
  id,
  display_name,
  role,
  assigned_units,
  status,
  approval_status
FROM public.profiles
WHERE account_type = 'STAFF'
  AND (assigned_units IS NULL OR cardinality(assigned_units) = 0);

-- 4. Staff accounts with inactive status
SELECT
  id,
  display_name,
  role,
  assigned_units,
  status,
  approval_status
FROM public.profiles
WHERE account_type = 'STAFF'
  AND status IN ('suspended', 'deactivated', 'deleted');

-- 5. Staff accounts with pending approval
SELECT
  id,
  display_name,
  role,
  assigned_units,
  status,
  approval_status
FROM public.profiles
WHERE account_type = 'STAFF'
  AND approval_status != 'approved';

-- 6. Profiles not linked to auth users by id
SELECT
  u.id AS auth_id,
  p.id AS profile_id,
  p.display_name,
  p.role,
  (u.id = p.id) AS id_matches
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
WHERE p.role IS NOT NULL
  AND (u.id IS NULL OR p.id IS NULL)
ORDER BY lower(p.display_name);

-- 7. Feature access defaults coverage
SELECT
  role,
  count(*) AS feature_key_count
FROM public.feature_access_defaults
GROUP BY role
ORDER BY role;

-- 8. Per-user overrides count
SELECT
  count(*) AS total_overrides,
  (SELECT count(DISTINCT user_id) FROM public.feature_access_overrides) AS users_with_overrides
FROM public.feature_access_overrides;

-- 9. Carwash-related overrides that revoke features
SELECT
  user_id,
  feature_key,
  level
FROM public.feature_access_overrides
WHERE feature_key LIKE 'carwash.%'
  AND level = 'none'
ORDER BY user_id, feature_key;