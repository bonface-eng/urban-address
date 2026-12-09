-- READ-ONLY recovery inventory. No profile/auth data is inserted, updated,
-- deleted, or reset here. Restore missing identities only from a verified
-- backup/export and retain the original auth.users.id as profiles.id.
BEGIN READ ONLY;

SELECT to_regclass('public.staff_profiles') AS staff_profiles_table,
       to_regclass('public.profiles') AS actual_profile_table;

SELECT (SELECT count(*) FROM auth.users) AS auth_users,
       (SELECT count(*) FROM public.profiles) AS profiles,
       (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_users_without_profile,
       (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profiles_without_auth;

SELECT upper(coalesce(account_type,'(null)')) AS account_type,
       upper(coalesce(role,'(null)')) AS role,
       lower(coalesce(status,'(null)')) AS status,
       lower(coalesce(approval_status,'(null)')) AS approval_status,
       count(*) AS profile_count
FROM public.profiles
GROUP BY 1,2,3,4
ORDER BY 1,2,3,4;

-- Lists only missing links. An empty result means there is nothing to restore.
SELECT u.id AS original_auth_id, u.email, u.created_at AS auth_created_at
FROM auth.users u
LEFT JOIN public.profiles p ON p.id=u.id
WHERE p.id IS NULL
ORDER BY u.created_at;

SELECT p.display_name, p.role, p.account_type, p.approval_status,
       p.status, p.assigned_units, p.branch_ids, p.active_branch_id,
       (u.id IS NOT NULL) AS auth_linked
FROM public.profiles p
LEFT JOIN auth.users u ON u.id=p.id
WHERE lower(p.display_name) IN ('rahab mwangi','ruth wainaina')
ORDER BY lower(p.display_name), p.created_at_ms;

SELECT table_name
FROM information_schema.tables
WHERE table_schema='public' AND table_name IN (
  'staff_account_audit','staff_navigation_logs','staff_navigation_state',
  'staff_pins','terminal_device_staff'
)
ORDER BY table_name;

SELECT action,count(*) AS events,max(created_at) AS latest_event
FROM public.audit_logs
WHERE action IN ('USER_HARD_DELETED','USER_SOFT_DELETED')
GROUP BY action ORDER BY action;

ROLLBACK;
