-- Staff data recovery audit for production project ebcztrtyvswmeyswaslq.
-- This file is deliberately read-only: the current audit found no Auth/Profile
-- orphans and no verified backup/export was available to source missing values.
-- It will not fabricate, replace, or delete profiles. If an orphan appears,
-- restore only from the original-ID verified backup after checking foreign keys.
BEGIN READ ONLY;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Expected identity table public.profiles is missing; stop and restore schema from an approved backup.';
  END IF;
  IF to_regclass('public.staff_profiles') IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected public.staff_profiles exists; stop and reconcile schema before recovery.';
  END IF;
END $$;

SELECT (SELECT count(*) FROM auth.users) AS auth_users,
       (SELECT count(*) FROM public.profiles) AS profiles,
       (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_without_profile,
       (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profile_without_auth;

SELECT u.id AS original_auth_id,u.email,u.created_at AS auth_created_at
FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id
WHERE p.id IS NULL ORDER BY u.created_at;

SELECT p.display_name,p.role,p.account_type,p.approval_status,p.status,
       p.assigned_units,p.branch_ids,p.active_branch_id,(u.id IS NOT NULL) AS auth_linked
FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id
WHERE lower(p.display_name) IN ('rahab mwangi','ruth wainaina')
ORDER BY lower(p.display_name),p.created_at_ms;

SELECT table_name FROM information_schema.tables
WHERE table_schema='public' AND table_name IN (
  'staff_account_audit','staff_navigation_logs','staff_navigation_state','staff_pins','terminal_device_staff'
) ORDER BY table_name;

SELECT action,count(*) AS events,max(created_at) AS latest_event
FROM public.audit_logs
WHERE action IN ('USER_HARD_DELETED','USER_SOFT_DELETED')
GROUP BY action ORDER BY action;

ROLLBACK;
