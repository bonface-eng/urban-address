-- Store POS data and authorization inspection. Read-only; no policy is broadened.
BEGIN READ ONLY;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('inventory','orders','order_items','register_sessions','reconciliations')
ORDER BY table_name,ordinal_position;

SELECT tablename,policyname,roles,cmd,qual,with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('inventory','orders','order_items','register_sessions','reconciliations')
ORDER BY tablename,policyname;

SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer,pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('enforce_inventory_stock_rules','has_unit_access','can_access_order_unit')
ORDER BY p.proname;

SELECT c.relname AS table_name,t.tgname AS trigger_name,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname IN ('inventory','orders')
ORDER BY c.relname,t.tgname;

ROLLBACK;
