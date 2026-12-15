-- ============================================================
-- DIAGNOSTIC (READ-ONLY): Rahab Mwangi and Ruth Wainaina
-- Paste and run as ONE query. Result sections, in order:
--   1_PROFILE        profile + auth link + effective role key
--   2_AUTH_NO_PROFILE auth users matching the names but with no profile
--   3_DEFAULTS       feature_access_defaults rows for each person's role key
--   4_OVERRIDES      feature_access_overrides rows for each person
--   5_DIAGNOSIS      list of detected problems per person
--   6_GLOBAL         system-wide orphan counts
-- ============================================================
WITH targets AS (
  SELECT
    p.id                     AS profile_id,
    p.uid::text              AS uid,
    p.display_name,
    p.role,
    p.account_type,
    p.status,
    p.approval_status,
    p.assigned_units,
    p.active_branch_id,
    p.created_at,
    u.id                     AS auth_id,
    u.email,
    upper(trim(coalesce(p.role, '')))              AS role_norm,
    coalesce(cardinality(p.assigned_units), 0)     AS unit_count,
    EXISTS (
      SELECT 1 FROM unnest(p.assigned_units) a
      WHERE upper(trim(a::text)) = 'CARWASH'
    )                                              AS has_carwash
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p.display_name ILIKE ANY (ARRAY['%rahab%', '%mwangi%', '%ruth%', '%wainaina%'])
),
t AS (
  SELECT
    targets.*,
    CASE
      WHEN role_norm = 'CASHIER' AND has_carwash THEN 'CASHIER_CARWASH'
      ELSE role_norm
    END AS effective_role_key
  FROM targets
),
defaults AS (
  SELECT t.profile_id, to_jsonb(d) AS j
  FROM t
  JOIN public.feature_access_defaults d
    ON upper(trim(coalesce(to_jsonb(d)->>'role', to_jsonb(d)->>'role_key', '')))
       IN (t.effective_role_key, t.role_norm)
),
overrides AS (
  SELECT t.profile_id, to_jsonb(o) AS j
  FROM t
  JOIN public.feature_access_overrides o
    ON o.user_id = t.profile_id
)

-- 1. PROFILE
SELECT 1 AS sec_no, '1_PROFILE' AS section, t.display_name AS person,
  jsonb_build_object(
    'profile_id', t.profile_id,
    'auth_id', t.auth_id,
    'email', t.email,
    'uid', t.uid,
    'id_matches_auth', (t.auth_id IS NOT NULL),
    'role', t.role,
    'account_type', t.account_type,
    'status', t.status,
    'approval_status', t.approval_status,
    'assigned_units', t.assigned_units,
    'active_branch_id', t.active_branch_id,
    'effective_role_key', t.effective_role_key,
    'created_at', t.created_at
  ) AS detail
FROM t

UNION ALL
-- 2. AUTH USERS WITH NO PROFILE (name/email matches)
SELECT 2, '2_AUTH_NO_PROFILE', u.email,
  jsonb_build_object('auth_id', u.id, 'email', u.email, 'created_at', u.created_at)
FROM auth.users u
WHERE (lower(u.email) LIKE '%rahab%' OR lower(u.email) LIKE '%mwangi%'
    OR lower(u.email) LIKE '%ruth%'  OR lower(u.email) LIKE '%wainaina%')
  AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)

UNION ALL
-- 3. DEFAULTS FOR THEIR ROLE KEY
SELECT 3, '3_DEFAULTS', t.display_name, d.j
FROM defaults d
JOIN t ON t.profile_id = d.profile_id

UNION ALL
-- 4. PER-USER OVERRIDES
SELECT 4, '4_OVERRIDES', t.display_name, o.j
FROM overrides o
JOIN t ON t.profile_id = o.profile_id

UNION ALL
-- 5. DIAGNOSIS
SELECT 5, '5_DIAGNOSIS', t.display_name,
  jsonb_build_object(
    'effective_role_key', t.effective_role_key,
    'default_rows_found', (SELECT count(*) FROM defaults d WHERE d.profile_id = t.profile_id),
    'override_rows_found', (SELECT count(*) FROM overrides o WHERE o.profile_id = t.profile_id),
    'issues', to_jsonb(array_remove(ARRAY[
      CASE WHEN t.auth_id IS NULL THEN 'Profile id has NO matching auth user (id mismatch)' END,
      CASE WHEN t.role_norm = '' THEN 'Role is null or empty' END,
      CASE WHEN t.role_norm = 'CLIENT' THEN 'Role is CLIENT, so no staff workspace features' END,
      CASE WHEN t.unit_count = 0 THEN 'assigned_units is empty, so unit-specific features are hidden' END,
      CASE WHEN t.role_norm = 'CASHIER' AND NOT t.has_carwash
           THEN 'Cashier without CARWASH unit, resolves to base CASHIER only' END,
      CASE WHEN lower(coalesce(t.status, '')) <> 'active'
           THEN 'Status is not active: ' || coalesce(t.status, '(null)') END,
      CASE WHEN lower(coalesce(t.approval_status, '')) <> 'approved'
           THEN 'Approval status is not approved: ' || coalesce(t.approval_status, '(null)') END,
      CASE WHEN NOT EXISTS (SELECT 1 FROM defaults d WHERE d.profile_id = t.profile_id)
           THEN 'No feature_access_defaults rows for role key ' || t.effective_role_key END
    ], NULL))
  )
FROM t

UNION ALL
-- 6. GLOBAL ORPHAN COUNTS
SELECT 6, '6_GLOBAL', 'system',
  jsonb_build_object(
    'auth_without_profile',
      (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE p.id IS NULL),
    'profile_without_auth',
      (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id WHERE u.id IS NULL)
  )

ORDER BY sec_no, person;