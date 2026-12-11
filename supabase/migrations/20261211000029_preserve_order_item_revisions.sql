-- Preserve normalized sales-line history and paid order immutability.
-- This is forward-only: historical rows are retained and superseded by status.
BEGIN;

-- Application clients can cancel or void orders, but cannot erase financial history.
REVOKE DELETE ON public.orders, public.order_items, public.carwash_jobs
  FROM anon, authenticated;
DROP POLICY IF EXISTS "orders_delete" ON public.orders;
DROP POLICY IF EXISTS "carwash_jobs_delete" ON public.carwash_jobs;

-- Replace the old cascading order-item relationship without touching any rows.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND conname = 'order_items_order_id_restrict_fkey'
  ) THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT order_items_order_id_restrict_fkey
      FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT NOT VALID;
  END IF;
END;
$$;
ALTER TABLE public.order_items VALIDATE CONSTRAINT order_items_order_id_restrict_fkey;
ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_order_id_fkey;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS line_id text,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_order_items_line_revision
  ON public.order_items(order_id, line_id, revision)
  WHERE line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_items_current_lines
  ON public.order_items(order_id, item_index, revision DESC)
  WHERE status IS DISTINCT FROM 'SUPERSEDED';

CREATE OR REPLACE FUNCTION public.sync_order_items_from_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item jsonb;
  idx integer := 0;
  stable_line_id text;
  next_revision integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.items IS NOT DISTINCT FROM OLD.items THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    upper(COALESCE(OLD.status, '')) IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED')
    OR upper(COALESCE(OLD.payment_status, '')) IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED')
  ) AND NEW.items IS DISTINCT FROM OLD.items THEN
    RAISE EXCEPTION 'Paid order line items are immutable; record an additive correction instead.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.order_items
     SET status = 'SUPERSEDED', superseded_at = now()
   WHERE order_id = NEW.id AND status IS DISTINCT FROM 'SUPERSEDED';

  IF NEW.items IS NOT NULL AND jsonb_typeof(NEW.items) = 'array' THEN
    FOR item IN SELECT value FROM jsonb_array_elements(NEW.items)
    LOOP
      stable_line_id := COALESCE(NULLIF(item ->> 'lineId', ''), NEW.id || ':' || idx::text);
      SELECT COALESCE(max(revision), 0) + 1 INTO next_revision
        FROM public.order_items
       WHERE order_id = NEW.id AND line_id = stable_line_id;

      INSERT INTO public.order_items (
        order_id, item_index, line_id, revision, product_id, department,
        name, category, price, quantity, notes, status, commission
      ) VALUES (
        NEW.id, idx, stable_line_id, next_revision,
        NULLIF(item ->> 'productId', ''),
        COALESCE(NULLIF(btrim(COALESCE(item ->> 'department', '')), ''), NEW.department),
        COALESCE(item ->> 'name', 'Item'), COALESCE(item ->> 'category', 'General'),
        COALESCE((item ->> 'price')::numeric(12,2), 0),
        COALESCE((item ->> 'quantity')::numeric(12,2), 1), item ->> 'notes',
        COALESCE(item ->> 'status', 'COMMITTED'),
        COALESCE((item ->> 'commission')::numeric(12,2), 0)
      );
      idx := idx + 1;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.sync_order_items_from_order() IS
  'Appends a new normalized line revision and flags prior revisions SUPERSEDED; it never deletes order item history.';

COMMIT;
