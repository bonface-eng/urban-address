====================================================================
URBAN ADDRESS STAFF WORKSPACE SIDEBAR - ACCOUNT INVESTICATION
Rahab Mwangi & Ruth Wainaina
====================================================================

PRODUCTION DB: ebcztrtyvswmeyswaslq
COMMIT REFERENCE: a42b402 (all code fixes already applied)

====================================================================
STEP 1: LOCATE THE ACCOUNTS (run these in Supabase SQL editor)
====================================================================

-- 1a. Find auth users matching Rahab Mwangi
SELECT id AS auth_id, email, created_at
FROM auth.users
WHERE lower(email) LIKE '%rahab%' 
   OR lower(email) LIKE '%mwangi%';

-- 1b. Find profiles matching Rahab Mwangi
SELECT id AS profile_id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at, updated_at
FROM public.profiles
WHERE lower(display_name) LIKE '%rahab%'
   OR lower(display_name) LIKE '%mwangi%';

-- 1c. Find auth users matching Ruth Wainaina
SELECT id AS auth_id, email, created_at
FROM auth.users
WHERE lower(email) LIKE '%ruth%'
   OR lower(email) LIKE '%wainaina%';

-- 1d. Find profiles matching Ruth Wainaina
SELECT id AS profile_id, uid, display_name, role, account_type, status, approval_status,
       assigned_units, active_branch_id, created_at, updated_at
FROM public.profiles
WHERE lower(display_name) LIKE '%ruth%'
   OR lower(display_name) LIKE '%wainaina%';

-- 1e. Full join: auth users vs profiles, flag mismatches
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
  (u.id = p.id) AS id_matches,
  -- Flag specific issues
  CASE WHEN p.role IS NULL THEN 'MISSING_ROLE' ELSE NULL END AS role_flag,
  CASE WHEN p.status IN ('suspended','deactivated','deleted') THEN 'INACTIVE' ELSE NULL END AS status_flag,
  CASE WHEN cardinality(p.assigned_units) = 0 THEN 'EMPTY_UNITS' ELSE NULL END AS units_flag,
  CASE WHEN p.role NOT LIKE 'CASHIER%' AND p.role NOT LIKE 'SUPERVISOR%' 
       AND p.role != 'MANAGER' AND p.role != 'ADMIN' 
       AND p.role != 'SUPER_ADMIN' THEN 'UNKNOWN_ROLE' ELSE NULL END AS role_type_flag
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
WHERE lower(p.display_name) IN ('rahab mwangi', 'ruth wainaina')
ORDER BY lower(p.display_name), u.id;

====================================================================
STEP 2: TRACE THE RESOLUTION (run after Step 1 results are known)
====================================================================

-- 2a. Check feature_access_defaults for relevant role keys
SELECT * FROM public.feature_access_defaults
WHERE lower(role) IN ('cashier', 'cashier_carwash', 'supervisor', 'manager')
ORDER BY role, feature_key;

-- 2b. Check feature_access_overrides for these two users (replace USER_IDs)
SELECT * FROM public.feature_access_overrides
WHERE user_id IN ('RAHAB_AUTH_ID', 'RUTH_AUTH_ID')
ORDER BY user_id, feature_key;

-- 2c. Staff profile integrity check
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

-- 2d. Expected resolution trace (populate after knowing actual data)

-- effectiveRoleKey(role, assignedUnits):
--   If role='CASHIER' and assignedUnits includes 'CARWASH' -> 'CASHIER_CARWASH'
--   Otherwise -> role as-is (upper-cased)

-- ROLE_DEFAULTS.CASHIER_CARWASH has:
--   carwash.attendant_performance: 'manage'
--   carwash.commissions: 'manage'
--   carwash.commission_rates: 'manage'
--   carwash.commission_payouts: 'manage'
--   carwash.queue: 'none'
--   carwash.services: 'none'
--   petty_cash_finance: 'none'

-- ROLE_DEFAULTS.CASHIER has (no carwash features):
--   dashboard: 'view', settings: 'view', pos: 'manage', kds: 'view'
--   sales_history: 'view', customers: 'view', petty_cash_finance: 'view'

-- If profile not found -> resolvedRole = 'CLIENT' -> no workspace features

====================================================================
STEP 3: DIAGNOSE - After running Steps 1-2, report:
====================================================================
For each account, report:
- auth_id, profile_id, id_matches (yes/no)
- role value, assigned_units array
- effectiveRoleKey result
- feature_access_defaults rows for that role key
- feature_access_overrides rows for that user
- resolved features (what the app computes)
- expected features (what should appear)
- MISSING: what's not showing but should

Root cause categories (check all that apply):
[ ] profile not found by profiles.id, fell through to CLIENT fallback
[ ] assignedUnits missing CARWASH, so effectiveRoleKey=CASHIER (no carwash features)
[ ] feature_access_overrides revokes carwash.attendant_performance (level='none')
[ ] role stored in unrecognised form (case/whitespace/legacy name)
[ ] no feature_access_defaults rows for the resulting role key
[ ] overrides keyed to wrong user_id or uid
[ ] RLS policies block reading feature_access_defaults/overrides/profiles
[ ] account inactive/suspended/approval_status='pending'

====================================================================
STEP 4: FIX - After diagnosing, apply the smallest change
====================================================================
PREFERRED: Data migration (create new migration file)
- Place in supabase/migrations/ with timestamp after 20261215093000_feature_access_grants.sql
- Idempotent, transaction-wrapped, uses ON CONFLICT
- Corrects role normalisation, assignedUnits, missing defaults, or bad overrides
- Identifies users by auth/profile id, NOT by name pattern

SECONDARY: Config update
- Add feature_access_defaults rows for ALL accounts with that role key
- Following existing pattern (how CASHIER_CARWASH is seeded)

TERTIARY: Code fix
- Only if resolution logic bug
- Fix in shared helper, not sidebar component

====================================================================
STEP 5: GUARANTEE FOR FUTURE ACCOUNTS
====================================================================
- Ensure staff signup always assigns valid role + assignedUnits
- Add DB-level check or trigger if profile can silently produce
  no resolvable features
- Make empty-nav state show: "Role: {role_key}, Contact admin to assign features"
- This makes the problem diagnosable in future

====================================================================
STEP 6: VERIFY
====================================================================
- npx tsc --noEmit
- npx vitest run (full suite)
- Production build: next build
- Manual: sign in as each account, hard refresh, confirm sidebar items
- Confirm /attendants opens for CASHIER + CARWASH

====================================================================
NEXT STEPS:
1. Run the Step 1 SQL queries in the Supabase SQL editor
2. Paste the results back here
3. I will trace the resolution and diagnose the root cause
4. Then I'll provide the migration fix