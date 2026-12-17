-- =============================================================================
-- Urban Auto Express — Staff PIN Supabase Source-of-Truth Migration (corrected)
-- =============================================================================
-- IMPORTANT: Review before production execution.
--
-- This migration is based on the supplied original SQL. It preserves existing
-- staff_pins rows and PIN salt/hash values. It does not alter auth.users,
-- passwords, sales, inventory, or other business records.
--
-- It corrects the invalid pg_administration.revoke/grant calls using native
-- PostgreSQL REVOKE/GRANT, and corrects several SQL defects in the supplied
-- version (STABLE write function, EXCLUDED references outside INSERT, and
-- attempt-table column/key inconsistencies).
--
-- REQUIRED EXISTING SCHEMA (checked below):
--   public.staff_pins(uid, pin_salt, pin_hash, updated_at)
--   public.profiles(id)
--   public.terminal_device_staff(uid, pin_salt, pin_hash)
--
-- The supplied source code assumes profiles.id is the Supabase Auth UUID.
-- If your real schema uses a different mapping, STOP and adapt the identity
-- checks before running this migration. This script deliberately fails rather
-- than guessing.
--
-- IMPORTANT AUTH DESIGN:
--   * PIN hashes are generated and verified in trusted server-side code.
--   * Never send PIN hashes/salts to the browser.
--   * A database function does not itself mint a Supabase Auth session.
--   * Do not expose this SECURITY DEFINER RPC to anon.
--   * The service_role key must remain server-side only.
--
-- Run against a backup/staging project first. Execute manually in Supabase SQL
-- Editor only after confirming the preflight assumptions below.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Preflight: required tables and columns. No changes are made if assumptions
--    do not match the actual project.
-- -----------------------------------------------------------------------------
DO $preflight$
DECLARE
  missing_items text[] := ARRAY[]::text[];
  item text;
BEGIN
  IF to_regclass('public.staff_pins') IS NULL THEN
    missing_items := array_append(missing_items, 'table public.staff_pins');
  END IF;
  IF to_regclass('public.profiles') IS NULL THEN
    missing_items := array_append(missing_items, 'table public.profiles');
  END IF;
  IF to_regclass('public.terminal_device_staff') IS NULL THEN
    missing_items := array_append(missing_items, 'table public.terminal_device_staff');
  END IF;

  IF to_regclass('public.staff_pins') IS NOT NULL THEN
    FOREACH item IN ARRAY ARRAY['uid','pin_salt','pin_hash','updated_at'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='staff_pins'
          AND column_name=item
      ) THEN
        missing_items := array_append(missing_items, 'staff_pins.' || item);
      END IF;
    END LOOP;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='profiles'
         AND column_name='id'
     ) THEN
    missing_items := array_append(missing_items, 'profiles.id');
  END IF;

  IF to_regclass('public.terminal_device_staff') IS NOT NULL THEN
    FOREACH item IN ARRAY ARRAY['uid','pin_salt','pin_hash'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema='public' AND table_name='terminal_device_staff'
          AND column_name=item
      ) THEN
        missing_items := array_append(missing_items, 'terminal_device_staff.' || item);
      END IF;
    END LOOP;
  END IF;

  IF cardinality(missing_items) > 0 THEN
    RAISE EXCEPTION
      'Migration stopped: schema prerequisites not met: %',
      array_to_string(missing_items, ', ');
  END IF;
END
$preflight$;