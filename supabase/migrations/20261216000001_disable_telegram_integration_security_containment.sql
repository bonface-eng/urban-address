-- Security containment: disable Telegram integration database access.
-- Preserve all Telegram rows and tables for forensic investigation.
-- Do not drop evidence or restore privileges without explicit security review.

DO $contain$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relname LIKE 'telegram\\_%' ESCAPE '\\'
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE %s FROM PUBLIC, anon, authenticated, service_role',
      t.rel
    );
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.rel);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t.rel);
    EXECUTE format(
      'COMMENT ON TABLE %s IS %L',
      t.rel,
      'Telegram integration disabled as a security containment measure on 2026-12-16. Preserve table and rows for forensic review; do not re-enable without explicit authorization.'
    );
  END LOOP;
END
$contain$;
