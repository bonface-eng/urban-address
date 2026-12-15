-- ===========================================================================
-- READ-ONLY AUDIT: urban-address-staff-workspace-permission-audit.sql
-- Inspect all staff profiles, roles, assigned units, feature access,
-- and identify accounts with empty or incomplete workspace sidebar.
-- Run in Supabase SQL editor as postgres/owner.
-- Does NOT modify any data. Read-only.
-- ===========================================================================

-- === GLOBAL SUMMARY ===
SELECT
  (SELECT count(*) FROM auth.users) AS auth_users,
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_without_profile,
  (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profile_without_auth;

-- === STAFF PROFILE DISTRIBUTION ===
SELECT
  upper(coalesce(p.role, '(null)')) AS role,
  upper(coalesce(p.account_type, '(null)')) AS account_type,
  lower(coalesce(p.status, '(null)')) AS status,
  lower(coalesce(p.approval_status, '(null)')) AS approval_status,
  cardinality(p.assigned_units) AS assigned_unit_count,
  count(*) AS profile_count
FROM public.profiles p
GROUP BY 1, 2, 3, 4, 5
ORDER BY 1, 2, 3, 4, 5;

-- === ACTIVE AND APPROVED STAFF (the accounts we care about) ===
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.account_type,
  p.status,
  p.approval_status,
  p.assigned_units,
  (u.id IS NOT NULL) AS linked_to_auth
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
ORDER BY lower(p.display_name);

-- === ACTIVE/APPROVED STAFF WITH POTENTIAL ISSUES ===
-- 1. Active/approved staff with null/empty role
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.assigned_units
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND (p.role IS NULL OR trim(p.role) = '');

-- 2. Active/approved staff with mixed-case or whitespace role
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.assigned_units
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND p.role IS NOT NULL
  AND trim(p.role) != upper(trim(p.role));

-- 3. Active/approved CASHIER without CARWASH in assigned_units
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.assigned_units
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND upper(trim(p.role)) = 'CASHIER'
  AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
       OR NOT (p.assigned_units && array['CARWASH']));

-- 4. Active/approved CASHIER with CARWASH in assignedUnits (should have features)
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.assigned_units
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND upper(trim(p.role)) = 'CASHIER'
  AND (p.assigned_units && array['CARWASH']);

-- 5. Active/approved staff with role not in supported enum
SELECT
  p.id AS profile_id,
  p.display_name,
  p.role,
  p.account_type
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
  AND upper(p.role) NOT IN ('CLIENT', 'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN');

-- 6. Pending/rejected/suspended accounts that should NOT have baseline
SELECT
  p.id AS profile_id,
  p.display_name,
  upper(p.role) AS role,
  p.status,
  p.approval_status
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE NOT (lower(p.status) = 'active' AND lower(p.approval_status) = 'approved')
  AND p.account_type = 'STAFF'
ORDER BY lower(p.display_name);

-- === FEATURE ACCESS DEFAULTS COVERAGE ===
-- Show which role keys have how many feature defaults defined
SELECT
  upper(coalesc(d.role, '(null)')) AS role,
  count(d.feature_key) AS feature_key_count
FROM public.feature_access_defaults d
GROUP BY 1
ORDER BY 1;

-- === MISSING DEFAULTS FOR KEY ROLES ===
-- Expected: CASHIER should have 7 defaults (dashboard, settings, pos, kds, sales_history, customers, petty_cash_finance)
--          CASHIER_CARWASH should have 7 defaults (attendant_performance manage,
--          commissions manage, commission_rates manage, commission_payouts manage,
--          queue none, services none, petty_cash_finance none)
--          SUPERVISOR/MANAGER/ADMIN/SUPER_ADMIN should have many defaults
SELECT
  upper(coalesce(d.role, '(null)')) AS role,
  count(d.feature_key) AS defined_count,
  -- Check if CASHIER_CARWASH carwash features are present
  bool_and(
    CASE WHEN d.role = 'CASHIER_CARWASH' THEN
      CASE d.feature_key
        WHEN 'carwash.attendant_performance' THEN true
        WHEN 'carwash.commissions' THEN true
        WHEN 'carwash.commission_rates' THEN true
        WHEN 'carwash.commission_payouts' THEN true
        ELSE true  -- other keys are optional for CASHIER_CARWASH
      END
    ELSE true END
  ) AS carwash_defaults_ok
FROM public.feature_access_defaults d
GROUP BY 1
HAVING role IN ('CASHIER', 'CASHIER_CARWASH', 'SUPERVISOR', 'MANAGER', 'ADMIN')
ORDER BY 1;

-- === PER-USER OVERRIDES ANALYSIS ===
-- Show all overrides for active/approved staff
SELECT
  o.user_id,
  upper(coalesce(p.role, '(null)')) AS role,
  o.feature_key,
  o.level,
  (o.level = 'none') AS revokes_feature
FROM public.feature_access_overrides o
JOIN public.profiles p ON p.id = o.user_id
WHERE lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND p.account_type = 'STAFF'
ORDER BY o.user_id, o.feature_key;

-- === CARWASH OVERRIDES THAT REVOKE FEATURES ===
-- These are the overrides that, if present for a CASHIER+CARWASH account,
-- would suppress carwash features even after role normalisation
SELECT
  o.user_id,
  upper(coalesce(p.display_name, '(null)')) AS staff_name,
  o.feature_key,
  o.level
FROM public.feature_access_overrides o
JOIN public.profiles p ON p.id = o.user_id
WHERE upper(trim(p.role)) = 'CASHIER'
  AND p.assigned_units && array['CARWASH']
  AND o.feature_key LIKE 'carwash.%'
ORDER BY o.user_id, o.feature_key;

-- === PROFILE AUTH LINKAGE STATUS ===
-- Profiles linked to auth users by id vs by uid vs not linked at all
SELECT
  upper(coalesce(p.role, '(null)')) AS role,
  p.status,
  p.approval_status,
  count(*) FILTER (WHERE u.id = p.id) AS linked_by_id,
  count(*) FILTER (WHERE p.uid IS NOT NULL AND u.id != p.id) AS linked_by_uid_fallback,
  count(*) FILTER (WHERE u.id IS NULL) AS not_linked
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE p.account_type = 'STAFF'
GROUP BY 1, 2, 3
ORDER BY 1, 2;

-- === SUMMARY: ACCOUNTS NEEDING REPAIR ===
-- Active/approved staff where the resolved feature access would be empty
-- (role not normalised, assigned_units missing CARWASH, or overrides revoking all)
SELECT
  p.id AS profile_id,
  p.display_name,
  upper(trim(p.role)) AS role,
  p.assigned_units AS assigned_units_raw,
  cardinality(p.assigned_units) AS unit_count,
  lower(p.status) AS status,
  lower(p.approval_status) AS approval_status,
  CASE
    WHEN p.role IS NULL OR trim(p.role) = '' THEN 'null/empty role'
    WHEN trim(p.role) != upper(trim(p.role)) THEN 'role case/whitespace mismatch'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
             OR NOT (p.assigned_units && array['CARWASH'])) THEN 'missing CARWASH in assigned_units'
    WHEN upper(trim(p.role)) = 'CASHIER'
         AND EXISTS (
       SELECT 1 FROM public.feature_access_overrides o
       WHERE o.user_id = p.id
         AND o.feature_key LIKE 'carwash.%'
         AND o.level = 'none') THEN 'overrides revoking carwash features'
    ELSE 'unknown' END AS issue_flag
FROM public.profiles p
WHERE p.account_type = 'STAFF'
  AND lower(p.status) = 'active'
  AND lower(p.approval_status) = 'approved'
  AND (
    p.role IS NULL OR trim(p.role) = ''
    OR trim(p.role) != upper(trim(p.role))
    OR (upper(trim(p.role)) = 'CASHIER'
        AND (p.assigned_units IS NULL OR cardinality(p.assigned_units) = 0
             OR NOT (p.assigned_units && array['CARWASH'])))
  )
ORDER BY lower(p.display_name);