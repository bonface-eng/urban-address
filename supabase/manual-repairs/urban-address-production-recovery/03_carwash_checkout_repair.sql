-- Car Wash checkout schema/policy validation. The verified vehicle RLS change
-- is already applied by migration 20261209000025_fix_vehicle_pos_checkout_rls.sql.
-- This file is read-only and does not create sales or payments tables.
BEGIN READ ONLY;

SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('vehicles','orders','order_items','carwash_jobs','inventory')
ORDER BY table_name, ordinal_position;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('vehicles','orders','order_items','carwash_jobs','inventory')
ORDER BY tablename, policyname;

SELECT c.relname AS table_name, t.tgname AS trigger_name,
       p.proname AS function_name, p.prosecdef AS security_definer,
       pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
WHERE n.nspname='public' AND NOT t.tgisinternal
  AND c.relname IN ('vehicles','orders','order_items','carwash_jobs')
ORDER BY c.relname,t.tgname;

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       has_table_privilege('authenticated',format('public.%I',c.relname),'SELECT') AS select_grant,
       has_table_privilege('authenticated',format('public.%I',c.relname),'INSERT') AS insert_grant,
       has_table_privilege('authenticated',format('public.%I',c.relname),'UPDATE') AS update_grant
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('vehicles','orders','order_items','carwash_jobs','inventory')
ORDER BY c.relname;

ROLLBACK;
