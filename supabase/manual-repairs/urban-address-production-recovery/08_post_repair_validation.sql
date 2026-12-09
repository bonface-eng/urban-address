-- Read-only post-repair validation. Run role-specific JWT checks through an
-- authenticated API/integration test; SQL Editor owner context is insufficient.
BEGIN READ ONLY;

SELECT (SELECT count(*) FROM auth.users) AS auth_users,
       (SELECT count(*) FROM public.profiles) AS profiles,
       (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS auth_without_profile,
       (SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL) AS profile_without_auth;

SELECT c.relname,c.relrowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','vehicles','orders','order_items','inventory','carwash_jobs','system_incidents')
ORDER BY c.relname;

SELECT tablename,policyname,roles,cmd,qual,with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('profiles','vehicles','orders','order_items','inventory','carwash_jobs','system_incidents')
ORDER BY tablename,policyname;

SELECT p.display_name,p.role,p.account_type,p.approval_status,p.status,
       p.assigned_units,p.branch_ids,p.active_branch_id,(u.id IS NOT NULL) auth_linked
FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id
WHERE lower(p.display_name) IN ('rahab mwangi','ruth wainaina')
ORDER BY lower(p.display_name),p.created_at_ms;

ROLLBACK;
