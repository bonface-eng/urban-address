-- Run this ENTIRE file in a fresh Supabase SQL Editor query.
-- Safe to rerun. Idempotent: does nothing if objects don't exist.

BEGIN;

-- Drop functions (CASCADE removes dependencies from table/index)
DROP FUNCTION IF EXISTS public.clear_staff_pin_login_attempt(text);
DROP FUNCTION IF EXISTS public.consume_staff_pin_login_attempt(text, integer, integer);

-- Drop index
DROP INDEX IF EXISTS staff_pin_login_attempts_updated_at_idx;

-- Drop table
DROP TABLE IF EXISTS public.staff_pin_login_attempts;

COMMIT;