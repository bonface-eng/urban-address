-- Read-only POS policy/function inventory. Evaluate every listed policy together.
BEGIN READ ONLY;
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public'
  AND tablename IN ('profiles','role_permissions','orders','order_items','inventory','carwash_jobs','vehicles','user_held_bills')
ORDER BY tablename, cmd, policyname;

SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('is_staff','is_admin','has_permission','has_unit_access','can_access_order_unit','owns_user','is_kitchen')
ORDER BY p.proname;

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','role_permissions','orders','order_items','inventory','carwash_jobs','vehicles','user_held_bills');
ROLLBACK;
