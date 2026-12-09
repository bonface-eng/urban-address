-- Staff workspace and Realtime configuration inspection; read-only.
BEGIN READ ONLY;

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','system_config','notifications','reviews')
ORDER BY c.relname;

SELECT tablename,policyname,roles,cmd,qual,with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('profiles','system_config','notifications','reviews')
ORDER BY tablename,policyname;

SELECT pubname,schemaname,tablename
FROM pg_publication_tables
WHERE schemaname='public' AND tablename IN ('profiles','system_config','notifications','reviews')
ORDER BY pubname,tablename;

SELECT proname,pg_get_functiondef(oid) AS definition
FROM pg_proc WHERE oid IN (
  to_regprocedure('public.is_staff()'),to_regprocedure('public.is_admin()'),
  to_regprocedure('public.is_primary_super_admin()'),to_regprocedure('public.has_permission(text,text)')
)
ORDER BY proname;

ROLLBACK;
