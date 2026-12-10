-- Restore a single, server-authoritative commission path for paid Car Wash orders.
-- This migration is additive and does not rewrite historical financial records.

ALTER TABLE public.carwash_jobs
  ADD COLUMN IF NOT EXISTS commission_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS commission_reversed_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_reversal_reason text,
  ADD COLUMN IF NOT EXISTS commission_reversed_at bigint;

CREATE OR REPLACE FUNCTION public.create_paid_carwash_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  line jsonb;
  product_id text;
  service_rate numeric(12,2);
  line_price numeric(12,2);
  line_quantity numeric(12,2);
  subtotal numeric(14,2) := 0;
  raw_commission numeric(14,2) := 0;
  eligible_total numeric(14,2) := 0;
  commission_total numeric(12,2) := 0;
  existing_job_id text;
  service_label text;
  item_count integer := 0;
  was_eligible boolean := false;
  eligible_attendant boolean := false;
  rates_resolved boolean := true;
  commission_job_id text;
  reversed_job record;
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
    FOR line IN SELECT value FROM jsonb_array_elements(NEW.items)
    LOOP
      product_id := NULLIF(line ->> 'productId', '');
      line_price := GREATEST(COALESCE((line ->> 'price')::numeric, 0), 0);
      line_quantity := GREATEST(COALESCE((line ->> 'quantity')::numeric, 1), 0);
      IF line_price = 0 OR line_quantity = 0 THEN CONTINUE; END IF;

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
      raw_commission := raw_commission + (line_price * line_quantity * service_rate / 100);
    END LOOP;
  END IF;

  -- Orders.total is the amount actually paid. Scale for discounts, cap at the
  -- line subtotal so tax/extra charges do not increase commission.
  eligible_total := LEAST(GREATEST(COALESCE(NEW.total, 0), 0), subtotal);
  IF subtotal > 0 THEN
    commission_total := round(raw_commission * eligible_total / subtotal, 2);
  ELSE
    rates_resolved := false;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = NEW.attendant_id AND upper(role) = 'ATTENDANT'
  ) INTO eligible_attendant;
  IF NOT eligible_attendant THEN commission_total := 0; END IF;

  SELECT id INTO existing_job_id
    FROM public.carwash_jobs WHERE order_id = NEW.id
    ORDER BY created_at ASC, id ASC LIMIT 1;

  service_label := CASE
    WHEN item_count = 1 THEN COALESCE(NEW.items -> 0 ->> 'name', 'Car Wash service')
    WHEN item_count > 1 THEN item_count::text || ' Services'
    ELSE 'Car Wash service'
  END;

  IF existing_job_id IS NOT NULL THEN
    PERFORM set_config('urban.commission_engine', 'on', true);
    UPDATE public.carwash_jobs
       SET price = eligible_total,
           commission = commission_total,
           commission_verified = (eligible_attendant AND rates_resolved),
           updated_at = now()
     WHERE id = existing_job_id;
    PERFORM set_config('urban.commission_engine', 'off', true);
    commission_job_id := existing_job_id;
  ELSE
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
    commission_job_id := NEW.id;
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
BEFORE INSERT OR UPDATE OF commission ON public.carwash_jobs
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
BEGIN
  IF upper(COALESCE(NEW.type, '')) <> 'CARWASH' THEN RETURN NEW; END IF;

  IF upper(COALESCE(NEW.status, '')) = 'REFUNDED'
     OR upper(COALESCE(NEW.payment_status, '')) = 'REFUNDED'
     OR upper(COALESCE(NEW.status, '')) = 'CANCELLED' THEN
    refund_amount := GREATEST(COALESCE(NEW.total, 0), 0);
    refund_reason := CASE WHEN upper(COALESCE(NEW.status, '')) = 'CANCELLED'
      THEN 'ORDER_CANCELLED' ELSE 'ORDER_REFUNDED' END;
  ELSIF upper(COALESCE(NEW.status, '')) = 'PARTIALLY_REFUNDED'
        OR COALESCE(NEW.refunded_amount, NEW.refund_total, 0) > 0 THEN
    refund_amount := LEAST(
      GREATEST(COALESCE(NEW.refunded_amount, NEW.refund_total, 0), 0),
      GREATEST(COALESCE(NEW.total, 0), 0)
    );
    refund_reason := 'PARTIAL_REFUND';
  ELSE
    RETURN NEW;
  END IF;

  PERFORM set_config('urban.commission_engine', 'on', true);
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
     RETURNING id, commission, commission_reversed_amount
  LOOP
    INSERT INTO public.audit_logs (
      action, user_id, actor_id, actor_type, details, severity, timestamp_ms
    ) VALUES (
      'CARWASH_COMMISSION_REVERSED', 'SYSTEM', NEW.id, 'SYSTEM',
      format('Job %s / order %s: reversed KES %s of KES %s commission (%s).',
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
