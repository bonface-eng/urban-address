-- Restore a single, server-authoritative commission path for paid Car Wash orders.
-- This migration is additive and does not rewrite historical financial records.

BEGIN;

ALTER TABLE public.carwash_jobs
  ADD COLUMN IF NOT EXISTS commission_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS commission_reversed_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_reversal_reason text,
  ADD COLUMN IF NOT EXISTS commission_reversed_at bigint;

CREATE TABLE IF NOT EXISTS public.carwash_commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id text NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  line_item_id text NOT NULL,
  line_index integer NOT NULL,
  product_id text,
  service_name text NOT NULL,
  attendant_id text NOT NULL,
  attendant_name text NOT NULL,
  base_amount numeric(12,2) NOT NULL,
  rate numeric(5,2),
  commission_amount numeric(12,2) NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('EARNED', 'REVERSAL', 'ADJUSTMENT')),
  event_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('POSTED', 'PENDING_REVIEW', 'SUPERSEDED', 'VOIDED')),
  calculation_version text NOT NULL DEFAULT 'carwash-v1',
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT 'SYSTEM',
  UNIQUE (ticket_id, line_item_id, attendant_id, entry_type, event_key)
);

CREATE INDEX IF NOT EXISTS idx_carwash_commission_ledger_attendant_date
  ON public.carwash_commission_ledger (attendant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_carwash_commission_ledger_ticket
  ON public.carwash_commission_ledger (ticket_id, line_index, created_at);

ALTER TABLE public.carwash_commission_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS carwash_commission_ledger_select ON public.carwash_commission_ledger;
CREATE POLICY carwash_commission_ledger_select ON public.carwash_commission_ledger
  FOR SELECT USING (
    public.is_admin()
    OR (public.is_staff() AND public.has_unit_access('CARWASH')
        AND public.has_permission('carwash.commissions', 'view'))
    OR public.owns_user(attendant_id)
  );
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.carwash_commission_ledger FROM anon, authenticated;
GRANT SELECT ON public.carwash_commission_ledger TO authenticated;

CREATE OR REPLACE FUNCTION public.create_paid_carwash_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  line record;
  line_detail record;
  product_id text;
  service_rate numeric(12,2);
  line_price numeric(12,2);
  line_quantity numeric(12,2);
  subtotal numeric(14,2) := 0;
  line_commission numeric(12,2);
  commission_base numeric(12,2);
  line_records jsonb := '[]'::jsonb;
  line_index integer := 0;
  eligible_total numeric(14,2) := 0;
  commission_total numeric(12,2) := 0;
  existing_job_id text;
  service_label text;
  item_count integer := 0;
  was_eligible boolean := false;
  eligible_attendant boolean := false;
  rates_resolved boolean := true;
  existing_job_commission numeric(12,2) := 0;
  existing_job_verified boolean := false;
  job_can_finalize boolean := true;
  line_id text;
BEGIN
  IF upper(COALESCE(NEW.type, '')) <> 'CARWASH'
     OR NOT (upper(COALESCE(NEW.status, '')) = 'PAID'
             OR upper(COALESCE(NEW.payment_status, '')) = 'PAID') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    was_eligible := upper(COALESCE(OLD.status, '')) = 'PAID'
      OR upper(COALESCE(OLD.payment_status, '')) = 'PAID';
    -- A later edit to an already-paid order must not re-rate or overwrite earnings.
    IF was_eligible THEN RETURN NEW; END IF;
  END IF;

  IF jsonb_typeof(NEW.items) = 'array' THEN
    item_count := jsonb_array_length(NEW.items);
    FOR line IN SELECT value, ordinality FROM jsonb_array_elements(NEW.items) WITH ORDINALITY AS x(value, ordinality)
    LOOP
      line_index := (line.ordinality - 1)::integer;
      product_id := NULLIF(line.value ->> 'productId', '');
      IF COALESCE(line.value ->> 'price', '') !~ '^\d+(\.\d{1,2})?$'
         OR COALESCE(line.value ->> 'quantity', '1') !~ '^\d+(\.\d+)?$' THEN
        rates_resolved := false;
        line_price := 0;
        line_quantity := 0;
      ELSE
        line_price := greatest(COALESCE((line.value ->> 'price')::numeric, 0), 0);
        line_quantity := greatest(COALESCE((line.value ->> 'quantity')::numeric, 1), 0);
      END IF;

      service_rate := NULL;
      IF product_id IS NOT NULL THEN
        SELECT commission INTO service_rate
          FROM public.carwash_services WHERE id = product_id AND is_active = true;
        IF service_rate IS NULL THEN
          SELECT commission INTO service_rate
            FROM public.inventory WHERE id = product_id AND unit = 'CARWASH' AND archived = false;
        END IF;
      END IF;

      -- No client-supplied rate fallback: an unknown catalog entry earns zero
      -- until its configured policy can be verified in the catalog.
      IF service_rate IS NULL THEN rates_resolved := false; END IF;
      service_rate := GREATEST(LEAST(COALESCE(service_rate, 0), 100), 0);
      subtotal := subtotal + (line_price * line_quantity);
      line_records := line_records || jsonb_build_array(jsonb_build_object(
        'line_index', line_index,
        'line_item_id', NEW.id || ':' || line_index::text,
        'product_id', product_id,
        'service_name', COALESCE(line.value ->> 'name', 'Car Wash service'),
        'line_amount', line_price * line_quantity,
        'rate', service_rate
      ));
    END LOOP;
  END IF;

  -- Orders.total is the amount actually paid. Scale for discounts, cap at the
  -- line subtotal so tax/extra charges do not increase commission.
  eligible_total := LEAST(GREATEST(COALESCE(NEW.total, 0), 0), subtotal);
  IF subtotal <= 0 THEN
    rates_resolved := false;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = NEW.attendant_id AND upper(role) = 'ATTENDANT'
  ) INTO eligible_attendant;
  SELECT id, commission, commission_verified INTO existing_job_id, existing_job_commission, existing_job_verified
    FROM public.carwash_jobs WHERE order_id = NEW.id
    ORDER BY created_at ASC, id ASC LIMIT 1;

  -- Preserve any existing financial amount for review; only a previously
  -- empty, unverified pending job may be finalized by this first paid transition.
  IF COALESCE(existing_job_commission, 0) > 0 OR COALESCE(existing_job_verified, false) THEN
    job_can_finalize := false;
  END IF;

  FOR line_detail IN SELECT value FROM jsonb_array_elements(line_records)
  LOOP
    commission_base := CASE WHEN subtotal > 0
      THEN round((line_detail.value ->> 'line_amount')::numeric * eligible_total / subtotal, 2)
      ELSE 0 END;
    line_commission := CASE
      WHEN line_detail.value ->> 'rate' IS NULL THEN 0
      ELSE round(commission_base * (line_detail.value ->> 'rate')::numeric / 100, 2)
    END;
    line_id := line_detail.value ->> 'line_item_id';
    INSERT INTO public.carwash_commission_ledger (
      ticket_id, line_item_id, line_index, product_id, service_name,
      attendant_id, attendant_name, base_amount, rate, commission_amount,
      entry_type, event_key, status
    ) VALUES (
      NEW.id, line_id, (line_detail.value ->> 'line_index')::integer,
      line_detail.value ->> 'product_id', line_detail.value ->> 'service_name',
      COALESCE(NULLIF(NEW.attendant_id, ''), 'Unassigned'),
      COALESCE(NULLIF(NEW.attendant_name, ''), 'Unassigned'), commission_base,
      (line_detail.value ->> 'rate')::numeric,
      CASE WHEN eligible_attendant AND rates_resolved AND job_can_finalize THEN line_commission ELSE 0 END,
      'EARNED', 'original',
      CASE WHEN eligible_attendant AND rates_resolved AND job_can_finalize THEN 'POSTED' ELSE 'PENDING_REVIEW' END
    ) ON CONFLICT (ticket_id, line_item_id, attendant_id, entry_type, event_key) DO NOTHING;
    IF eligible_attendant AND rates_resolved AND job_can_finalize THEN
      commission_total := commission_total + line_commission;
    END IF;
  END LOOP;

  service_label := CASE
    WHEN item_count = 1 THEN COALESCE(NEW.items -> 0 ->> 'name', 'Car Wash service')
    WHEN item_count > 1 THEN item_count::text || ' Services'
    ELSE 'Car Wash service'
  END;

  IF existing_job_id IS NOT NULL AND job_can_finalize THEN
    PERFORM set_config('urban.commission_engine', 'on', true);
    UPDATE public.carwash_jobs
       SET price = eligible_total,
           commission = commission_total,
           commission_verified = (eligible_attendant AND rates_resolved),
           updated_at = now()
     WHERE id = existing_job_id;
    PERFORM set_config('urban.commission_engine', 'off', true);
  ELSIF existing_job_id IS NULL THEN
    PERFORM set_config('urban.commission_engine', 'on', true);
    INSERT INTO public.carwash_jobs (
      id, firebase_id, order_id, job_type, plate_number, vehicle_make,
      vehicle_model, vehicle_color, carpet_dimensions, service, status,
      attendant_id, attendant_name, price, commission, commission_verified,
      customer_id, timestamp_ms
    ) VALUES (
      NEW.id, NEW.id, NEW.id,
      CASE WHEN NEW.job_type = 'CARPET' THEN 'CARPET' ELSE 'VEHICLE' END,
      COALESCE(NEW.plate_number, ''), NEW.vehicle_make, NEW.vehicle_model,
      NEW.vehicle_color, NEW.carpet_dimensions, service_label, 'QUEUED',
      COALESCE(NULLIF(NEW.attendant_id, ''), 'Unassigned'),
      COALESCE(NULLIF(NEW.attendant_name, ''), 'Unassigned'),
      eligible_total, commission_total, (eligible_attendant AND rates_resolved), NEW.customer_id,
      COALESCE(NEW.timestamp_ms, (extract(epoch FROM now()) * 1000)::bigint)
    );
    PERFORM set_config('urban.commission_engine', 'off', true);
  END IF;

  INSERT INTO public.audit_logs (
    action, user_id, actor_id, actor_name, actor_type, details, severity, timestamp_ms
  ) VALUES (
    'CARWASH_COMMISSION_FINALIZED', 'SYSTEM', NEW.cashier_id,
    NEW.cashier_name, 'SYSTEM',
    format('Order %s: KES %s commission for attendant %s; verified=%s.',
      NEW.id, commission_total, COALESCE(NEW.attendant_id, 'Unassigned'),
      (eligible_attendant AND rates_resolved)),
    CASE WHEN eligible_attendant AND rates_resolved THEN 'INFO' ELSE 'WARNING' END,
    (extract(epoch FROM now()) * 1000)::bigint
  );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_carwash_job_commission()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('urban.commission_engine', true) IS DISTINCT FROM 'on'
     AND current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    IF (TG_OP = 'INSERT' AND (
         COALESCE(NEW.commission, 0) <> 0
         OR COALESCE(NEW.commission_verified, false)
         OR COALESCE(NEW.commission_reversed_amount, 0) <> 0
         OR NEW.commission_reversal_reason IS NOT NULL
         OR NEW.commission_reversed_at IS NOT NULL
       ))
       OR (TG_OP = 'UPDATE' AND (
         NEW.commission IS DISTINCT FROM OLD.commission
         OR NEW.commission_verified IS DISTINCT FROM OLD.commission_verified
         OR NEW.commission_reversed_amount IS DISTINCT FROM OLD.commission_reversed_amount
         OR NEW.commission_reversal_reason IS DISTINCT FROM OLD.commission_reversal_reason
         OR NEW.commission_reversed_at IS DISTINCT FROM OLD.commission_reversed_at
       )) THEN
      RAISE EXCEPTION 'Car Wash commissions are calculated by the trusted payment workflow.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_carwash_job_commission ON public.carwash_jobs;
CREATE TRIGGER trg_protect_carwash_job_commission
BEFORE INSERT OR UPDATE OF commission, commission_verified, commission_reversed_amount,
  commission_reversal_reason, commission_reversed_at ON public.carwash_jobs
FOR EACH ROW
EXECUTE FUNCTION public.protect_carwash_job_commission();

DROP TRIGGER IF EXISTS trg_create_paid_carwash_job ON public.orders;
CREATE TRIGGER trg_create_paid_carwash_job
AFTER INSERT OR UPDATE OF status, payment_status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.create_paid_carwash_job();

COMMENT ON FUNCTION public.create_paid_carwash_job() IS
  'Creates or finalizes one Car Wash job only after payment, deriving commission from the server-side service catalog.';
COMMENT ON FUNCTION public.protect_carwash_job_commission() IS
  'Prevents browser and ordinary authenticated writes from setting or changing Car Wash commission amounts or verification.';

CREATE OR REPLACE FUNCTION public.reverse_carwash_commission_on_refund()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  refund_amount numeric(12,2);
  refund_reason text;
  reversed_job record;
  earned_line record;
  prior_reversed numeric(12,2);
  target_reversal numeric(12,2);
  reversal_delta numeric(12,2);
  reversal_id uuid;
BEGIN
  IF upper(COALESCE(NEW.type, '')) <> 'CARWASH' THEN RETURN NEW; END IF;
  IF NOT (
    upper(COALESCE(OLD.status, '')) IN ('PAID', 'PARTIALLY_REFUNDED')
    OR upper(COALESCE(OLD.payment_status, '')) = 'PAID'
  ) THEN RETURN NEW; END IF;

  IF upper(COALESCE(NEW.status, '')) = 'REFUNDED'
     OR upper(COALESCE(NEW.payment_status, '')) = 'REFUNDED'
     OR upper(COALESCE(NEW.status, '')) = 'CANCELLED' THEN
    refund_amount := GREATEST(COALESCE(NEW.total, 0), 0);
    refund_reason := CASE WHEN upper(COALESCE(NEW.status, '')) = 'CANCELLED'
      THEN 'ORDER_CANCELLED' ELSE 'ORDER_REFUNDED' END;
  ELSIF upper(COALESCE(NEW.status, '')) = 'PARTIALLY_REFUNDED'
        OR COALESCE(NEW.refunded_amount, NEW.refund_total, 0) > 0 THEN
    refund_amount := LEAST(
      GREATEST(COALESCE(NEW.refunded_amount, 0), COALESCE(NEW.refund_total, 0), 0),
      GREATEST(COALESCE(NEW.total, 0), 0)
    );
    refund_reason := 'PARTIAL_REFUND';
  ELSE
    RETURN NEW;
  END IF;

  PERFORM set_config('urban.commission_engine', 'on', true);
  FOR earned_line IN
    SELECT * FROM public.carwash_commission_ledger
    WHERE ticket_id = NEW.id AND entry_type = 'EARNED' AND status = 'POSTED'
  LOOP
    SELECT COALESCE(sum(-commission_amount), 0) INTO prior_reversed
    FROM public.carwash_commission_ledger
    WHERE ticket_id = NEW.id AND line_item_id = earned_line.line_item_id
      AND attendant_id = earned_line.attendant_id AND entry_type = 'REVERSAL' AND status = 'POSTED';
    target_reversal := CASE WHEN COALESCE(NEW.total, 0) <= 0
      THEN earned_line.commission_amount
      ELSE round(earned_line.commission_amount * LEAST(refund_amount / NEW.total, 1), 2)
    END;
    reversal_delta := target_reversal - prior_reversed;
    IF reversal_delta > 0 THEN
      INSERT INTO public.carwash_commission_ledger (
        ticket_id, line_item_id, line_index, product_id, service_name,
        attendant_id, attendant_name, base_amount, rate, commission_amount,
        entry_type, event_key, status, calculation_version, currency, created_by
      ) VALUES (
        NEW.id, earned_line.line_item_id, earned_line.line_index, earned_line.product_id,
        earned_line.service_name, earned_line.attendant_id, earned_line.attendant_name,
        CASE WHEN COALESCE(NEW.total, 0) <= 0 THEN -earned_line.base_amount
          ELSE -round(earned_line.base_amount * LEAST(refund_amount / NEW.total, 1), 2) END,
        earned_line.rate, -reversal_delta, 'REVERSAL',
        'refund:' || to_char(refund_amount, 'FM999999999990.00'), 'POSTED',
        earned_line.calculation_version, earned_line.currency, 'SYSTEM'
      ) ON CONFLICT (ticket_id, line_item_id, attendant_id, entry_type, event_key) DO NOTHING
      RETURNING id INTO reversal_id;

      IF reversal_id IS NOT NULL THEN
        INSERT INTO public.audit_logs (
          action, user_id, actor_id, actor_type, details, severity, timestamp_ms
        ) VALUES (
          'CARWASH_COMMISSION_REVERSED', 'SYSTEM', NEW.id, 'SYSTEM',
          format('Service line %s / order %s: reversed KES %s commission (%s).',
            earned_line.line_item_id, NEW.id, reversal_delta, refund_reason),
          'WARNING', (extract(epoch FROM now()) * 1000)::bigint
        );
      END IF;
      reversal_id := NULL;
    END IF;
  END LOOP;

  FOR reversed_job IN
    UPDATE public.carwash_jobs
     SET commission_reversed_amount = CASE
           WHEN COALESCE(NEW.total, 0) <= 0 THEN commission
           ELSE round(commission * LEAST(refund_amount / NEW.total, 1), 2)
         END,
         commission_reversal_reason = refund_reason,
         commission_reversed_at = COALESCE(NEW.refunded_at, (extract(epoch FROM now()) * 1000)::bigint),
         updated_at = now()
     WHERE order_id = NEW.id
       AND (commission_reversed_amount IS DISTINCT FROM CASE
              WHEN COALESCE(NEW.total, 0) <= 0 THEN commission
              ELSE round(commission * LEAST(refund_amount / NEW.total, 1), 2)
            END
         OR commission_reversal_reason IS DISTINCT FROM refund_reason)
     RETURNING id, commission, commission_reversed_amount
  LOOP
    INSERT INTO public.audit_logs (
      action, user_id, actor_id, actor_type, details, severity, timestamp_ms
    ) VALUES (
      'CARWASH_COMMISSION_REVERSAL_SNAPSHOT', 'SYSTEM', NEW.id, 'SYSTEM',
      format('Job %s / order %s: reversal snapshot KES %s of KES %s commission (%s).',
        reversed_job.id, NEW.id, reversed_job.commission_reversed_amount,
        reversed_job.commission, refund_reason),
      'WARNING', (extract(epoch FROM now()) * 1000)::bigint
    );
  END LOOP;
  PERFORM set_config('urban.commission_engine', 'off', true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reverse_carwash_commission_on_refund ON public.orders;
CREATE TRIGGER trg_reverse_carwash_commission_on_refund
AFTER UPDATE OF status, payment_status, refunded_amount, refund_total ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.reverse_carwash_commission_on_refund();

COMMENT ON FUNCTION public.reverse_carwash_commission_on_refund() IS
  'Records the proportional commission reversal for full or partial refunds without overwriting the original earned amount.';

COMMIT;
