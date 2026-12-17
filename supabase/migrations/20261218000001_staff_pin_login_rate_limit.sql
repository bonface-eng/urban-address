-- +goose Up
-- SQL in section 'Up' is executed when applying the migration.

BEGIN;

CREATE TABLE IF NOT EXISTS public.staff_pin_login_attempts (
    attempt_key text PRIMARY KEY
        CHECK (attempt_key ~ '^[0-9a-f]{64}$'),
    attempt_count integer NOT NULL DEFAULT 0
        CHECK (attempt_count >= 0),
    window_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    blocked_until timestamptz,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS staff_pin_login_attempts_updated_at_idx
    ON public.staff_pin_login_attempts (updated_at);

ALTER TABLE public.staff_pin_login_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.staff_pin_login_attempts
    FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public.staff_pin_login_attempts
    TO service_role;

-- Atomically records an authentication attempt.
-- The attempt that reaches p_max_attempts is allowed to be verified.
-- Attempts after that are denied until the time window expires.
CREATE OR REPLACE FUNCTION public.consume_staff_pin_login_attempt(
    p_attempt_key text,
    p_max_attempts integer DEFAULT 5,
    p_window_seconds integer DEFAULT 600
)
RETURNS TABLE (
    allowed boolean,
    retry_after_seconds integer,
    attempts_remaining integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $consume_staff_pin_login_attempt$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_count integer;
    v_blocked_until timestamptz;
    v_window_started_at timestamptz;
BEGIN
    IF p_attempt_key IS NULL
       OR p_attempt_key !~ '^[0-9a-f]{64}$'
       OR p_max_attempts IS NULL
       OR p_max_attempts < 1
       OR p_max_attempts > 20
       OR p_window_seconds IS NULL
       OR p_window_seconds < 30
       OR p_window_seconds > 3600 THEN
        RAISE EXCEPTION 'Invalid staff PIN rate-limit arguments'
            USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.staff_pin_login_attempts
    WHERE updated_at < v_now - interval '7 days';

    INSERT INTO public.staff_pin_login_attempts AS existing (
        attempt_key,
        attempt_count,
        window_started_at,
        blocked_until,
        updated_at
    )
    VALUES (
        p_attempt_key,
        1,
        v_now,
        CASE
            WHEN p_max_attempts = 1
                THEN v_now + make_interval(secs => p_window_seconds)
            ELSE NULL
        END,
        v_now
    )
    ON CONFLICT (attempt_key) DO UPDATE
    SET
        attempt_count = CASE
            WHEN existing.blocked_until IS NOT NULL
                 AND existing.blocked_until > v_now
                THEN existing.attempt_count + 1
            WHEN existing.window_started_at <=
                 v_now - make_interval(secs => p_window_seconds)
                THEN 1
            ELSE existing.attempt_count + 1
        END,
        window_started_at = CASE
            WHEN existing.blocked_until IS NOT NULL
                 AND existing.blocked_until > v_now
                THEN existing.window_started_at
            WHEN existing.window_started_at <=
                 v_now - make_interval(secs => p_window_seconds)
                THEN v_now
            ELSE existing.window_started_at
        END,
        blocked_until = CASE
            WHEN existing.blocked_until IS NOT NULL
                 AND existing.blocked_until > v_now
                THEN existing.blocked_until
            WHEN existing.window_started_at <=
                 v_now - make_interval(secs => p_window_seconds)
                THEN CASE
                    WHEN p_max_attempts = 1
                        THEN v_now + make_interval(secs => p_window_seconds)
                    ELSE NULL
                END
            WHEN existing.attempt_count + 1 >= p_max_attempts
                THEN v_now + make_interval(secs => p_window_seconds)
            ELSE NULL
        END,
        updated_at = v_now
    RETURNING
        existing.attempt_count,
        existing.blocked_until,
        existing.window_started_at
    INTO v_count, v_blocked_until, v_window_started_at;

    allowed := (v_count <= p_max_attempts);

    IF NOT allowed AND v_blocked_until IS NOT NULL THEN
        retry_after_seconds := GREATEST(
            1,
            CEIL(EXTRACT(EPOCH FROM (v_blocked_until - v_now)))::integer
        );
    ELSE
        retry_after_seconds := 0;
    END IF;

    attempts_remaining := GREATEST(0, p_max_attempts - v_count);

    RETURN NEXT;
END;
$consume_staff_pin_login_attempt$;

-- Clears the identity/IP bucket after successful authentication.
CREATE OR REPLACE FUNCTION public.clear_staff_pin_login_attempt(
    p_attempt_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $clear_staff_pin_login_attempt$
BEGIN
    IF p_attempt_key IS NULL
       OR p_attempt_key !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Invalid staff PIN rate-limit key'
            USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.staff_pin_login_attempts
    WHERE attempt_key = p_attempt_key;
END;
$clear_staff_pin_login_attempt$;

REVOKE ALL PRIVILEGES ON FUNCTION
    public.consume_staff_pin_login_attempt(text, integer, integer)
    FROM PUBLIC, anon, authenticated;

REVOKE ALL PRIVILEGES ON FUNCTION
    public.clear_staff_pin_login_attempt(text)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.consume_staff_pin_login_attempt(text, integer, integer)
    TO service_role;

GRANT EXECUTE ON FUNCTION
    public.clear_staff_pin_login_attempt(text)
    TO service_role;

COMMIT;