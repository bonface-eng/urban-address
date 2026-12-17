-- Independent staff PIN sign-in: durable, atomic brute-force protection.
-- No existing credentials or business records are changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.staff_pin_login_attempts (
  attempt_key text PRIMARY KEY CHECK (attempt_key ~ '^[0-9a-f]{64}$'),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS staff_pin_login_attempts_updated_at_idx
  ON public.staff_pin_login_attempts(updated_at);

ALTER TABLE public.staff_pin_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.staff_pin_login_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.staff_pin_login_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.consume_staff_pin_login_attempt(
  p_attempt_key text,
  p_max_attempts integer DEFAULT 5,
  p_window_seconds integer DEFAULT 600
)
RETURNS TABLE(allowed boolean, retry_after_seconds integer, attempts_remaining integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_row public.staff_pin_login_attempts%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_attempt_key IS NULL OR p_attempt_key !~ '^[0-9a-f]{64}$'
     OR p_max_attempts < 1 OR p_max_attempts > 20
     OR p_window_seconds < 30 OR p_window_seconds > 3600 THEN
    RAISE EXCEPTION 'Invalid PIN login limiter arguments';
  END IF;

  -- Keep only a short rolling history of opaque HMAC keys.
  DELETE FROM public.staff_pin_login_attempts
  WHERE updated_at < v_now - interval '7 days';

  INSERT INTO public.staff_pin_login_attempts(attempt_key)
  VALUES (p_attempt_key)
  ON CONFLICT (attempt_key) DO NOTHING;

  SELECT * INTO v_row
  FROM public.staff_pin_login_attempts
  WHERE attempt_key = p_attempt_key
  FOR UPDATE;

  IF v_row.blocked_until IS NOT NULL AND v_row.blocked_until > v_now THEN
    RETURN QUERY SELECT false,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.blocked_until - v_now)))::integer),
      0;
    RETURN;
  END IF;

  IF v_row.window_started_at <= v_now - make_interval(secs => p_window_seconds)
     OR (v_row.blocked_until IS NOT NULL AND v_row.blocked_until <= v_now) THEN
    v_row.attempt_count := 0;
    v_row.window_started_at := v_now;
  END IF;

  v_row.attempt_count := v_row.attempt_count + 1;
  v_row.blocked_until := CASE
    WHEN v_row.attempt_count >= p_max_attempts
      THEN v_now + make_interval(secs => p_window_seconds)
    ELSE NULL
  END;
  v_row.updated_at := v_now;

  UPDATE public.staff_pin_login_attempts
  SET attempt_count = v_row.attempt_count,
      window_started_at = v_row.window_started_at,
      blocked_until = v_row.blocked_until,
      updated_at = v_row.updated_at
  WHERE attempt_key = p_attempt_key;

  -- The fifth attempt is evaluated; subsequent attempts are blocked.
  RETURN QUERY SELECT true, 0, GREATEST(0, p_max_attempts - v_row.attempt_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.clear_staff_pin_login_attempt(p_attempt_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_attempt_key IS NULL OR p_attempt_key !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid PIN login limiter key';
  END IF;
  DELETE FROM public.staff_pin_login_attempts WHERE attempt_key = p_attempt_key;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_staff_pin_login_attempt(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_staff_pin_login_attempt(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_staff_pin_login_attempt(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.clear_staff_pin_login_attempt(text) TO service_role;

COMMIT;
