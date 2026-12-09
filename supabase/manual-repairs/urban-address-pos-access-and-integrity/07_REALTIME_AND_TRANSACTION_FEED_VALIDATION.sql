-- Read-only Realtime publication and event-feed inventory.
BEGIN READ ONLY;
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE schemaname='public' AND tablename IN ('orders','order_items','inventory','carwash_jobs')
ORDER BY pubname, tablename;

SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies WHERE schemaname='public'
  AND tablename IN ('orders','order_items','inventory','carwash_jobs')
ORDER BY tablename, policyname;

SELECT t.tgname, c.relname AS table_name, pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname='public'
  AND c.relname IN ('orders','order_items','inventory','carwash_jobs')
ORDER BY c.relname,t.tgname;
ROLLBACK;
