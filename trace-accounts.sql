-- ============================================================
-- STEP 1: Locate Rahab Mwangi and Ruth Wainaina accounts
-- ============================================================

-- Find auth users matching Rahab Mwangi
SELECT id AS auth_id, email, created_at
FROM auth.users
WHERE lower(email) LIKE '%rahab%' OR lower(email) LIKE '%mwangi%';

-- Find profiles matching Rahab Mwangi
SELECT id AS profile_id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at
FROM public.profiles
WHERE lower(display_name) LIKE '%rahab%' OR lower(display_name) LIKE '%mwangi%';

-- Find auth users matching Ruth Wainaina
SELECT id AS auth_id, email, created_at
FROM auth.users
WHERE lower(email) LIKE '%ruth%' OR lower(email) LIKE '%wainaina%';

-- Find profiles matching Ruth Wainaina
SELECT id AS profile_id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at
FROM public.profiles
WHERE lower(display_name) LIKE '%ruth%' OR lower(display_name) LIKE '%wainaina%';

-- ============================================================
-- JOIN: Match auth users to profiles and flag mismatches
-- ============================================================

-- Full join to see id match status and all field values
SELECT 
  u.id AS auth_id, 
  u.email,
  p.id AS profile_id, 
  p.uid,
  p.display_name,
  p.role,
  p.account_type,
  p.status,
  p.approval_status,
  p.assigned_units,
  p.active_branch_id,
  (u.id = p.id) AS id_matches_auth_to_profile
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
WHERE lower(p.display_name) IN ('rahab mwangi', 'ruth wainaina')
ORDER BY lower(p.display_name), u.id;

-- ============================================================
-- STEP 2: Check feature_access_defaults and feature_access_overrides
-- ============================================================

-- Check feature_access_defaults for CASHIER and CASHIER_CARWASH
SELECT * FROM public.feature_access_defaults 
WHERE lower(role) IN ('cashier', 'cashier_carwash')
ORDER BY role, feature_key;

-- Check feature_access_overrides for Rahab and Ruth
-- Note: we need their auth user IDs from the previous queries
SELECT * FROM public.feature_access_overrides 
WHERE user_id IN ('RAHAB_AUTH_ID', 'RUTH_AUTH_ID')
ORDER BY user_id, feature_key;

-- ============================================================
-- Expected resolution trace for CASHIER + CARWASH
-- ============================================================

-- effectiveRoleKey('CASHIER', ['CARWASH']) -> 'CASHIER_CARWASH'
-- ROLE_DEFAULTS.CASHIER_CARWASH has:
--   carwash.attendant_performance: 'manage'
--   carwash.commissions: 'manage'
--   carwash.commission_rates: 'manage'
--   carwash.commission_payouts: 'manage'
--   carwash.queue: 'none'
--   carwash.services: 'none'
--   petty_cash_finance: 'none'

-- If assignedUnits is empty or missing CARWASH:
-- effectiveRoleKey('CASHIER', []) -> 'CASHIER'
-- ROLE_DEFAULTS.CASHIER has only: dashboard, settings, pos, kds, sales_history, customers, petty_cash_finance

-- If role is wrong case or unknown:
-- effectiveRoleKey('cashier', ['carwash']) -> 'CASHIER' (toUpperCase fixes case)
-- effectiveRoleKey('CLIENT', ['CARWASH']) -> 'CLIENT' (no carwash features)

-- If profile not found by id, falls back to uid lookup
-- If both fail -> resolvedRole = 'CLIENT' -> no workspace features

-- If feature_access_overrides revokes all features:
-- resolveFeatureAccess returns 'none' for all features

-- If account is inactive/suspended:
-- resolveFeatureAccess returns 'none' (blocked at step 0)

-- ============================================================
-- STEP 3: Flag specific issues
-- ============================================================

-- Missing profile linked to auth user
SELECT 
  (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_without_profile,
  (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profile_without_auth;

-- Staff with role but no feature mapping
SELECT 
  upper(coalesce(p.role, '(null)')) AS role,
  upper(coalesce(p.account_type, '(null)')) AS account_type,
  lower(coalesce(p.status, '(null)')) AS status,
  lower(coalesce(p.approval_status, '(null)')) AS approval_status,
  cardinality(p.assigned_units) AS assigned_unit_count
FROM public.profiles p
WHERE lower(p.display_name) IN ('rahab mwangi', 'ruth wainaina')
GROUP BY 1, 2, 3, 4, 5
ORDER BY 1, 2, 3, 4, 5;