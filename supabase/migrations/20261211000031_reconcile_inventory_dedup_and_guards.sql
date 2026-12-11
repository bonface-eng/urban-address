-- Forward-only corrective migration:
-- 1. Allows SQL Editor / Supabase CLI / service_role maintenance on protect_inventory_department_changes
--    (fixing 20261208000024 forward-only without weakening authenticated user security).
-- 2. Deterministically deduplicates active (archived = false) inventory rows non-destructively into
--    public.inventory_dedup_audit (resolving the 7 duplicate groups from 20261206000016 and any legacy duplicates)
--    and guarantees the partial unique index inventory_unit_name_size_uidx (WHERE archived = false).
-- 3. Hardens log_inventory_price_change() search_path.
-- 4. Enhances create_paid_carwash_job() to match attendants on (uid OR id::text) and sync attendant_id/name
--    when finalizing pre-created online booking jobs, plus allows SQL Editor maintenance on protect_carwash_job_commission().

BEGIN;

-- 1. Forward-only fix for protect_inventory_department_changes (keeps 20261208000024 INSERT defaults + admin guard)
CREATE OR REPLACE FUNCTION public.protect_inventory_department_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR current_setting('request.jwt.claim.role', true) = 'service_role'
     OR current_user IN ('postgres', 'service_role', 'supabase_admin')
  THEN
    IF TG_OP = 'INSERT' AND NEW.department IS NULL THEN
      IF NEW.unit IN ('LOUNGE', 'CARWASH') THEN
        NEW.department := NEW.unit;
      ELSIF NEW.unit = 'STORE' AND COALESCE(NEW.needs_review, false) = false THEN
        NEW.department := 'STORE';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.department IS NULL THEN
      IF NEW.unit IN ('LOUNGE', 'CARWASH') THEN
        NEW.department := NEW.unit;
      ELSIF NEW.unit = 'STORE' AND COALESCE(NEW.needs_review, false) = false THEN
        NEW.department := 'STORE';
      END IF;
    END IF;

    IF NEW.department IS NOT NULL AND NEW.department <> NEW.unit AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only an administrator can assign a product to another department.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.department IS DISTINCT FROM OLD.department AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an administrator can change a product department.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Ensure inventory_dedup_audit exists and deduplicate active inventory rows non-destructively
CREATE TABLE IF NOT EXISTS public.inventory_dedup_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_key text NOT NULL,
  unit text NOT NULL,
  normalized_name text NOT NULL,
  normalized_size text NOT NULL,
  survivor_id text NOT NULL,
  loser_id text NOT NULL UNIQUE,
  survivor_stock_before numeric(12,2),
  loser_stock numeric(12,2),
  survivor_stock_after numeric(12,2),
  survivor_price numeric(12,2),
  loser_price numeric(12,2),
  order_ref_count integer NOT NULL DEFAULT 0,
  policy_note text NOT NULL,
  deduped_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_dedup_audit_survivor ON public.inventory_dedup_audit(survivor_id);
ALTER TABLE public.inventory_dedup_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view inventory dedup audit" ON public.inventory_dedup_audit;
CREATE POLICY "Admins can view inventory dedup audit" ON public.inventory_dedup_audit
  FOR SELECT TO authenticated
  USING (public.is_admin());

GRANT SELECT ON public.inventory_dedup_audit TO authenticated;

DO $$
DECLARE
  v_idxdef text;
BEGIN
  -- Ensure inventory.size is text and price/stock_level are nullable before dedup/index
  ALTER TABLE public.inventory ALTER COLUMN price DROP NOT NULL;
  ALTER TABLE public.inventory ALTER COLUMN stock_level DROP NOT NULL;
  ALTER TABLE public.inventory ALTER COLUMN size TYPE text USING size::text;

  WITH order_refs AS (
    SELECT elem ->> 'productId' AS product_id, count(*)::int AS ref_count
    FROM public.orders o
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END
    ) AS elem
    WHERE NULLIF(elem ->> 'productId', '') IS NOT NULL
    GROUP BY 1
    UNION ALL
    SELECT elem ->> 'productId' AS product_id, count(*)::int AS ref_count
    FROM public.user_held_bills hb
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(hb.items) = 'array' THEN hb.items ELSE '[]'::jsonb END
    ) AS elem
    WHERE NULLIF(elem ->> 'productId', '') IS NOT NULL
    GROUP BY 1
  ),
  ref_totals AS (
    SELECT product_id, sum(ref_count)::int AS total_refs
    FROM order_refs
    GROUP BY product_id
  ),
  ranked AS (
    SELECT
      i.id,
      i.unit,
      lower(i.name) AS norm_name,
      coalesce(i.size, '') AS norm_size,
      i.stock_level,
      i.price,
      i.created_at,
      COALESCE(rt.total_refs, 0) AS order_ref_count,
      ROW_NUMBER() OVER (
        PARTITION BY i.unit, lower(i.name), coalesce(i.size, '')
        ORDER BY
          COALESCE(rt.total_refs, 0) DESC,
          (i.price IS NOT NULL) DESC,
          i.created_at ASC,
          i.id ASC
      ) AS rn,
      COUNT(*) OVER (
        PARTITION BY i.unit, lower(i.name), coalesce(i.size, '')
      ) AS grp_count
    FROM public.inventory i
    LEFT JOIN ref_totals rt ON rt.product_id = i.id
    WHERE i.archived = false
  ),
  dup_groups AS (
    SELECT
      unit,
      norm_name,
      norm_size,
      MAX(id) FILTER (WHERE rn = 1) AS survivor_id,
      MAX(stock_level) FILTER (WHERE rn = 1) AS survivor_stock_before,
      MAX(price) FILTER (WHERE rn = 1) AS survivor_price,
      SUM(GREATEST(stock_level, 0)) FILTER (WHERE rn > 1 AND stock_level IS NOT NULL) AS loser_positive_sum,
      BOOL_OR(rn > 1 AND price IS NOT NULL AND price IS DISTINCT FROM (SELECT r2.price FROM ranked r2 WHERE r2.unit = ranked.unit AND r2.norm_name = ranked.norm_name AND r2.norm_size = ranked.norm_size AND r2.rn = 1 LIMIT 1)) AS has_price_conflict
    FROM ranked
    WHERE grp_count > 1
    GROUP BY unit, norm_name, norm_size
  ),
  group_targets AS (
    SELECT
      g.*,
      CASE
        WHEN g.survivor_stock_before IS NULL AND g.loser_positive_sum IS NULL THEN NULL
        ELSE COALESCE(g.survivor_stock_before, 0) + COALESCE(g.loser_positive_sum, 0)
      END AS survivor_stock_after
    FROM dup_groups g
  ),
  audit_ins AS (
    INSERT INTO public.inventory_dedup_audit (
      group_key, unit, normalized_name, normalized_size,
      survivor_id, loser_id, survivor_stock_before, loser_stock,
      survivor_stock_after, survivor_price, loser_price,
      order_ref_count, policy_note
    )
    SELECT
      r.unit || '|' || r.norm_name || '|' || r.norm_size,
      r.unit, r.norm_name, r.norm_size,
      gt.survivor_id, r.id, gt.survivor_stock_before, r.stock_level,
      gt.survivor_stock_after, gt.survivor_price, r.price,
      r.order_ref_count,
      'Non-destructive archive: survivor chosen by (order_ref_count DESC, non-null price DESC, created_at ASC, id ASC); positive loser stock carried over.'
    FROM ranked r
    JOIN group_targets gt
      ON gt.unit = r.unit AND gt.norm_name = r.norm_name AND gt.norm_size = r.norm_size
    WHERE r.grp_count > 1 AND r.rn > 1
    ON CONFLICT (loser_id) DO NOTHING
  ),
  upd_survivors AS (
    UPDATE public.inventory i
    SET
      stock_level = gt.survivor_stock_after,
      needs_review = i.needs_review OR COALESCE(gt.has_price_conflict, false),
      review_notes = CASE
        WHEN COALESCE(gt.has_price_conflict, false) THEN
          concat_ws('; ', NULLIF(i.review_notes, ''), 'Duplicate product merged with differing price; verify retail price.')
        ELSE i.review_notes
      END,
      updated_at = now()
    FROM group_targets gt
    WHERE i.id = gt.survivor_id
      AND (i.stock_level IS DISTINCT FROM gt.survivor_stock_after OR COALESCE(gt.has_price_conflict, false))
  )
  UPDATE public.inventory i
  SET
    archived = true,
    is_active = false,
    needs_review = true,
    review_notes = concat_ws('; ', NULLIF(i.review_notes, ''), format('Archived duplicate of survivor %s (migration 31 reconciliation).', gt.survivor_id)),
    updated_at = now()
  FROM ranked r
  JOIN group_targets gt
    ON gt.unit = r.unit AND gt.norm_name = r.norm_name AND gt.norm_size = r.norm_size
  WHERE i.id = r.id
    AND r.grp_count > 1
    AND r.rn > 1;

  SELECT indexdef INTO v_idxdef
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND tablename = 'inventory'
    AND indexname = 'inventory_unit_name_size_uidx';

  IF v_idxdef IS NOT NULL AND v_idxdef NOT ILIKE '%WHERE%' THEN
    DROP INDEX public.inventory_unit_name_size_uidx;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS inventory_unit_name_size_uidx
  ON public.inventory (unit, lower(name), coalesce(size, ''))
  WHERE archived = false;

-- 3. Harden log_inventory_price_change search_path
CREATE OR REPLACE FUNCTION public.log_inventory_price_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (OLD.price IS DISTINCT FROM NEW.price) THEN
    INSERT INTO public.price_history (product_id, old_price, new_price, changed_by, changed_at)
    VALUES (NEW.id, OLD.price, NEW.price, NEW.updated_by, now());
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Forward-only Car Wash commission engine improvements (when migration 28 objects exist)
DO $$
BEGIN
  IF to_regclass('public.carwash_commission_ledger') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'carwash_jobs' AND column_name = 'commission_verified'
     ) THEN
    CREATE OR REPLACE FUNCTION public.create_paid_carwash_job()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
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
      resolved_attendant_id text;
      resolved_attendant_name text;
    BEGIN
      IF upper(COALESCE(NEW.type, '')) <> 'CARWASH'
         OR NOT (upper(COALESCE(NEW.status, '')) = 'PAID'
                 OR upper(COALESCE(NEW.payment_status, '')) = 'PAID') THEN
        RETURN NEW;
      END IF;

      IF TG_OP = 'UPDATE' THEN
        was_eligible := upper(COALESCE(OLD.status, '')) = 'PAID'
          OR upper(COALESCE(OLD.payment_status, '')) = 'PAID';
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

      eligible_total := LEAST(GREATEST(COALESCE(NEW.total, 0), 0), subtotal);
      IF subtotal <= 0 THEN
        rates_resolved := false;
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE (uid = NEW.attendant_id OR id::text = NEW.attendant_id)
          AND upper(role) = 'ATTENDANT'
      ) INTO eligible_attendant;

      resolved_attendant_id := COALESCE(NULLIF(NEW.attendant_id, ''), 'Unassigned');
      resolved_attendant_name := COALESCE(NULLIF(NEW.attendant_name, ''), 'Unassigned');

      SELECT id, commission, commission_verified INTO existing_job_id, existing_job_commission, existing_job_verified
        FROM public.carwash_jobs WHERE order_id = NEW.id
        ORDER BY created_at ASC, id ASC LIMIT 1;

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
          resolved_attendant_id,
          resolved_attendant_name, commission_base,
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
               attendant_id = CASE
                 WHEN COALESCE(NULLIF(attendant_id, ''), 'Unassigned') = 'Unassigned'
                   THEN resolved_attendant_id
                 ELSE attendant_id
               END,
               attendant_name = CASE
                 WHEN COALESCE(NULLIF(attendant_name, ''), 'Unassigned') = 'Unassigned'
                   THEN resolved_attendant_name
                 ELSE attendant_name
               END,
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
          resolved_attendant_id,
          resolved_attendant_name,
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
    $fn$;

    CREATE OR REPLACE FUNCTION public.protect_carwash_job_commission()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
    AS $fn$
    BEGIN
      IF current_setting('urban.commission_engine', true) IS DISTINCT FROM 'on'
         AND current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
         AND NOT (auth.uid() IS NULL AND current_user IN ('postgres', 'service_role', 'supabase_admin')) THEN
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
    $fn$;
  END IF;
END $$;

COMMIT;
