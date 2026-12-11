-- Migration 12: Inventory schema adjustments, constraints, non-destructive dedup, price_history, and public_catalogue view
-- Allows nullable price and stock_level, changes size to text, adds metadata columns,
-- safely resolves duplicate active inventory rows into inventory_dedup_audit without deleting any row,
-- and creates a partial unique index on active (non-archived) rows.

BEGIN;

DROP VIEW IF EXISTS public.public_catalogue CASCADE;

-- 1. Alter public.inventory columns
ALTER TABLE public.inventory ALTER COLUMN price DROP NOT NULL;
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_price_check;
ALTER TABLE public.inventory ADD CONSTRAINT inventory_price_check CHECK (price IS NULL OR price >= 0);

ALTER TABLE public.inventory ALTER COLUMN stock_level DROP NOT NULL;
ALTER TABLE public.inventory ALTER COLUMN size TYPE text USING size::text;

ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS original_name text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS subcategory text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS track_stock boolean DEFAULT true;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS image_asset_key text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS needs_review boolean DEFAULT false;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS review_notes text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS source_ref text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS updated_by text;

-- 1b. Non-destructive duplicate inventory audit table & deterministic deduplication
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

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'inventory_dedup_audit' AND policyname = 'Admins can view inventory dedup audit'
  ) THEN
    CREATE POLICY "Admins can view inventory dedup audit" ON public.inventory_dedup_audit
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles
          WHERE profiles.id = auth.uid()
            AND profiles.role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER')
        )
      );
  END IF;
END $$;

DO $$
DECLARE
  v_idxdef text;
BEGIN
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
    review_notes = concat_ws('; ', NULLIF(i.review_notes, ''), format('Archived duplicate of survivor %s (migration 12 dedup).', gt.survivor_id)),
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

-- Partial unique index: prevents duplicate active (non-archived) unit/name/size items
-- while allowing archived historical duplicates to remain safely in public.inventory.
CREATE UNIQUE INDEX IF NOT EXISTS inventory_unit_name_size_uidx
  ON public.inventory (unit, lower(name), coalesce(size, ''))
  WHERE archived = false;

-- 2. Create price_history table
CREATE TABLE IF NOT EXISTS public.price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL,
  old_price numeric(12,2),
  new_price numeric(12,2),
  changed_by text,
  changed_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_price_history_product_id ON public.price_history(product_id);
CREATE INDEX IF NOT EXISTS idx_price_history_changed_at ON public.price_history(changed_at DESC);

-- Enable RLS on price_history
ALTER TABLE public.price_history ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'price_history' AND policyname = 'Admins can manage price history'
  ) THEN
    CREATE POLICY "Admins can manage price history" ON public.price_history
      FOR ALL TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles
          WHERE profiles.id = auth.uid()
          AND profiles.role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER')
        )
      );
  END IF;
END $$;

-- 3. Price change audit trigger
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

DROP TRIGGER IF EXISTS trg_inventory_price_change ON public.inventory;
CREATE TRIGGER trg_inventory_price_change
  AFTER UPDATE OF price ON public.inventory
  FOR EACH ROW
  EXECUTE FUNCTION public.log_inventory_price_change();

-- 4. Public catalogue view
DROP VIEW IF EXISTS public.public_catalogue CASCADE;
CREATE OR REPLACE VIEW public.public_catalogue AS
SELECT
  id,
  name,
  unit,
  category,
  subcategory,
  size,
  size_unit,
  price,
  image,
  image_url,
  CASE
    WHEN track_stock = false THEN true
    WHEN stock_level IS NULL THEN true
    WHEN stock_level > 0 THEN true
    ELSE false
  END AS is_available,
  CASE
    WHEN track_stock = false THEN 'untracked'
    WHEN stock_level IS NULL THEN 'uncounted'
    WHEN stock_level > (coalesce(min_stock, 0)) THEN 'in_stock'
    WHEN stock_level > 0 THEN 'low_stock'
    ELSE 'out_of_stock'
  END AS stock_status,
  is_active,
  archived
FROM public.inventory
WHERE archived = false AND is_active = true;

-- Grant select on public_catalogue and inventory
GRANT SELECT ON public.public_catalogue TO anon, authenticated;
GRANT SELECT ON public.inventory TO anon, authenticated;

COMMIT;
