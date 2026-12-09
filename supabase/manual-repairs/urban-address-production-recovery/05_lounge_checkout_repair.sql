-- Lounge / kitchen workflow inspection. Read-only; preserves KDS restrictions.
BEGIN READ ONLY;

SELECT table_name,column_name,data_type,is_nullable,column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('orders','order_items','inventory','register_sessions')
ORDER BY table_name,ordinal_position;

SELECT tablename,policyname,roles,cmd,qual,with_check
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('orders','order_items','inventory')
ORDER BY tablename,policyname;

SELECT p.proname,pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('enforce_kitchen_order_update','sync_order_items_from_order','validate_order_product_department','is_kitchen')
ORDER BY p.proname;

ROLLBACK;
