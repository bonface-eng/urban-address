-- Secure, atomic Car Wash attendant commission payouts and performance views.
-- Payouts remain append-only in admin_action_log; the earned ledger is never mutated.

BEGIN;

-- A unique idempotency key prevents the same client retry from creating a second
-- payout receipt. The per-attendant advisory lock below also serializes balance
-- checks across different simultaneous payout requests.
CREATE UNIQUE INDEX IF NOT EXISTS admin_action_log_commission_payout_idempotency_idx
  ON public.admin_action_log (target_id, (snapshot ->> 'idempotency_key'))
  WHERE action = 'COMMISSION_MARK_PAID'
    AND snapshot ? 'idempotency_key';

CREATE OR REPLACE FUNCTION public.record_carwash_commission_payout(
  p_attendant_id text,
  p_attendant_name text,
  p_amount numeric,
  p_payment_method text,
  p_reference text,
  p_reason text,
  p_period text,
  p_idempotency_key text,
  p_actor_id text,
  p_actor_email text,
  p_actor_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_amount numeric(12,2);
  v_earned numeric(14,2);
  v_previously_paid numeric(14,2);
  v_outstanding numeric(14,2);
  v_receipt_no text;
  v_snapshot jsonb;
  v_created_at timestamptz;
  v_existing_snapshot jsonb;
  v_existing_created_at timestamptz;
BEGIN
  IF NULLIF(btrim(p_attendant_id), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'ATTENDANT_ID_REQUIRED';
  END IF;
  IF NULLIF(btrim(p_idempotency_key), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'PAYOUT_AMOUNT_MUST_BE_POSITIVE';
  END IF;

  v_amount := round(p_amount, 2);
  IF p_amount <> v_amount THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'PAYOUT_AMOUNT_MAX_TWO_DECIMALS';
  END IF;

  -- Serialize all payout attempts for this attendant until this transaction commits.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_attendant_id, 0));

  SELECT snapshot, created_at
    INTO v_existing_snapshot, v_existing_created_at
  FROM public.admin_action_log
  WHERE action = 'COMMISSION_MARK_PAID'
    AND target_id = p_attendant_id
    AND snapshot ->> 'idempotency_key' = p_idempotency_key
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'recorded', true,
      'duplicate', true,
      'receipt', v_existing_snapshot,
      'createdAt', v_existing_created_at
    );
  END IF;

  -- The signed ledger sum naturally nets posted reversals and adjustments.
  SELECT COALESCE(sum(commission_amount), 0)::numeric(14,2)
    INTO v_earned
  FROM public.carwash_commission_ledger
  WHERE attendant_id = p_attendant_id
    AND status = 'POSTED';

  SELECT COALESCE(sum(
    CASE
      WHEN snapshot ->> 'amount' ~ '^-?[0-9]+(\\.[0-9]+)?$'
        THEN (snapshot ->> 'amount')::numeric
      ELSE 0
    END
  ), 0)::numeric(14,2)
    INTO v_previously_paid
  FROM public.admin_action_log
  WHERE action = 'COMMISSION_MARK_PAID'
    AND target_id = p_attendant_id;

  v_outstanding := round(v_earned - v_previously_paid, 2);
  IF v_amount > v_outstanding THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'PAYOUT_EXCEEDS_BALANCE',
      DETAIL = format('KES %s available.', to_char(v_outstanding, 'FM999999999990.00'));
  END IF;

  v_receipt_no := 'CWP-' ||
    to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  v_snapshot := jsonb_build_object(
    'actor_role', COALESCE(NULLIF(btrim(p_actor_role), ''), 'STAFF'),
    'actor_email', COALESCE(p_actor_email, ''),
    'attendant_id', p_attendant_id,
    'attendant_name', COALESCE(NULLIF(btrim(p_attendant_name), ''), p_attendant_id),
    'amount', v_amount,
    'payment_method', COALESCE(NULLIF(btrim(p_payment_method), ''), 'Cash'),
    'reference', COALESCE(p_reference, ''),
    'reason', COALESCE(p_reason, ''),
    'idempotency_key', p_idempotency_key,
    'receipt_no', v_receipt_no,
    'earned_total', v_earned,
    'previously_paid', v_previously_paid,
    'outstanding_before', v_outstanding,
    'outstanding_after', round(v_outstanding - v_amount, 2),
    'period', COALESCE(p_period, 'ALL TIME'),
    'processed_at', clock_timestamp()
  );

  INSERT INTO public.admin_action_log (
    actor_id, actor_email, action, target_type, target_id, snapshot
  )
  VALUES (
    p_actor_id,
    p_actor_email,
    'COMMISSION_MARK_PAID',
    'attendant',
    p_attendant_id,
    v_snapshot
  )
  RETURNING created_at INTO v_created_at;

  RETURN jsonb_build_object(
    'recorded', true,
    'duplicate', false,
    'receipt', v_snapshot,
    'createdAt', v_created_at
  );
END;
$function$;

-- This is an internal backend operation. SECURITY INVOKER preserves the
-- service-role privilege boundary; browser roles cannot invoke the RPC.
REVOKE ALL ON FUNCTION public.record_carwash_commission_payout(
  text, text, numeric, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_carwash_commission_payout(
  text, text, numeric, text, text, text, text, text, text, text, text
) TO service_role;

-- Existing performance views were created with default SECURITY DEFINER
-- semantics. Make them obey the ledger's RLS policy when queried by a user.
ALTER VIEW public.attendant_performance_summary SET (security_invoker = true);
ALTER VIEW public.attendant_performance_all SET (security_invoker = true);
REVOKE SELECT ON public.attendant_performance_summary, public.attendant_performance_all FROM anon;
GRANT SELECT ON public.attendant_performance_summary, public.attendant_performance_all TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
