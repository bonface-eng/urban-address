-- =============================================================================
-- Urban Auto Express — Staff PIN Supabase Source-of-Truth Rollback
-- =============================================================================
-- PURPOSE
--   Safely remove the optional database objects introduced by the
--   staff_pin_supabase_source_of_truth.sql migration, when those objects exist.
--
-- SAFETY
--   * This script does NOT delete rows from public.staff_pins.
--   * This script does NOT delete rows from public.terminal_device_staff.
--   * This script does NOT reset PINs or passwords.
--   * This script does NOT drop columns or discard column values.
--   * This script does NOT restore broad PUBLIC/anon/authenticated access.
--   * Functions are dropped without CASCADE. If another object depends on one,
--     PostgreSQL will stop and report the dependency instead of deleting it.
--
-- IMPORTANT
--   1. Review the forward migration and confirm these object names were created
--      specifically for that migration before running this rollback.
--   2. Run this in the intended Supabase project's SQL Editor.
--   3. Take an appropriate backup before changing production database objects.
--   4. This is a metadata/object rollback, not a full restoration of previous
--      grants, policies, application code, or authentication behavior.
--
-- WHY THIS VERSION FIXES ERROR 42P01
--   DROP POLICY ... ON a_table fails if the table itself does not exist.
--   IF EXISTS only handles a missing policy; it does not handle a missing table.
--   The guarded DO blocks below check to_regclass() before dropping policies.
--
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- I. Remove the attempt-throttle policy/table, only if the table exists.
-- -----------------------------------------------------------------------------
DO $rollback$
BEGIN
    IF to_regclass('public.staff_pin_attempts') IS NOT NULL THEN
        EXECUTE
            'DROP POLICY IF EXISTS staff_pin_attempts_self_policy
             ON public.staff_pin_attempts';

        EXECUTE 'DROP TABLE public.staff_pin_attempts';
    ELSE
        RAISE NOTICE
            'Skipping public.staff_pin_attempts: table does not exist.';
    END IF;
END
$rollback$;

-- -----------------------------------------------------------------------------
-- II. Drop migration-specific RPC functions, if present.
--
-- This discovers the exact argument signature from PostgreSQL's catalog, so
-- it works whether a function has zero arguments or one/more arguments.
--
-- It drops every overload with either listed name. Confirm these function
-- names are dedicated to this migration before running the rollback.
-- CASCADE is intentionally not used.
-- -----------------------------------------------------------------------------
DO $rollback$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT
            n.nspname AS schema_name,
            p.proname AS function_name,
            pg_get_function_identity_arguments(p.oid) AS identity_arguments
        FROM pg_proc AS p
        JOIN pg_namespace AS n
            ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prokind = 'f'
          AND p.proname IN (
              'staff_pin_credential_metadata',
              'set_staff_pin_credential'
          )
    LOOP
        EXECUTE format(
            'DROP FUNCTION IF EXISTS %I.%I(%s)',
            fn.schema_name,
            fn.function_name,
            fn.identity_arguments
        );

        RAISE NOTICE 'Dropped function %.%(%)',
            fn.schema_name,
            fn.function_name,
            fn.identity_arguments;
    END LOOP;
END
$rollback$;

-- -----------------------------------------------------------------------------