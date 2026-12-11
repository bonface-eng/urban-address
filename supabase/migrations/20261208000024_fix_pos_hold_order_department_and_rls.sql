-- =============================================================================
-- 20261208000024_fix_pos_hold_order_department_and_rls.sql
--
-- 1. Ensures inventory inserts default department safely for single-department
--    units (LOUNGE, CARWASH) and non-review STORE items while preserving admin-only
--    department reassignment protection.
-- 2. Records item department on normalized public.order_items rows.
-- 3. Validates both order-level and per-item product departments on Lounge and
--    Store orders/held bills using SQLSTATE 22023 (HTTP 400 validation error)
--    instead of 42501 (HTTP 403 authorization error).
-- 4. Aligns public.user_held_bills RLS policies with unit-scoped POS permissions
--    on public.orders, and permits authorized POS cashiers/supervisors with
--    orders.create + unit access to deduct stock during sale checkout while
--    blocking any non-stock catalog modifications or stock increases.
-- 5. Backfills existing active Lounge held bills whose items are verified
--    Lounge products so legacy open tabs can be recalled, edited, and closed.
-- =============================================================================

BEGIN;

-- 1. Default department on new inventory rows when omitted, keeping admin guard intact
CREATE OR REPLACE FUNCTION public.protect_inventory_department_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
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

-- 2. Add department column to normalized public.order_items and keep it synced
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS department text;

CREATE OR REPLACE FUNCTION public.sync_order_items_from_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item jsonb;
  idx integer := 0;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    upper(COALESCE(OLD.status, '')) IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED')
    OR upper(COALESCE(OLD.payment_status, '')) IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED')
  ) AND NEW.items IS DISTINCT FROM OLD.items THEN
    RAISE EXCEPTION 'Paid order line items are immutable; record a correction instead.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.order_items
     SET status = 'SUPERSEDED'
   WHERE order_id = NEW.id AND status IS DISTINCT FROM 'SUPERSEDED';
  IF NEW.items IS NOT NULL AND jsonb_typeof(NEW.items) = 'array' THEN
    FOR item IN SELECT * FROM jsonb_array_elements(NEW.items) LOOP
      INSERT INTO public.order_items (
        order_id, item_index, product_id, department, name, category, price, quantity, notes, status, commission
      ) VALUES (
        NEW.id,
        idx,
        NULLIF(item ->> 'productId', ''),
        COALESCE(NULLIF(btrim(COALESCE(item ->> 'department', '')), ''), NEW.department),
        COALESCE(item ->> 'name', 'Item'),
        COALESCE(item ->> 'category', 'General'),
        COALESCE((item ->> 'price')::numeric(12,2), 0),
        COALESCE((item ->> 'quantity')::numeric(12,2), 1),
        item ->> 'notes',
        COALESCE(item ->> 'status', 'COMMITTED'),
        COALESCE((item ->> 'commission')::numeric(12,2), 0)
      );
      idx := idx + 1;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Validate order and item product departments with proper validation SQLSTATE (22023 -> HTTP 400)
CREATE OR REPLACE FUNCTION public.validate_order_product_department()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  item jsonb;
  product_id text;
  item_department text;
  product_unit text;
  product_department text;
BEGIN
  IF NEW.type NOT IN ('LOUNGE', 'STORE') THEN
    RETURN NEW;
  END IF;

  IF NEW.department IS NULL THEN
    IF TG_OP = 'INSERT'
       OR NEW.items IS DISTINCT FROM OLD.items
       OR NEW.type IS DISTINCT FROM OLD.type
    THEN
      RAISE EXCEPTION 'New Lounge and Store orders must identify the product department.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  IF jsonb_typeof(COALESCE(NEW.items, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Order items must be a JSON array.'
      USING ERRCODE = '22023';
  END IF;

  FOR item IN
    SELECT value FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) AS value
  LOOP
    IF TG_OP = 'INSERT' OR NEW.items IS DISTINCT FROM OLD.items THEN
      item_department := NULLIF(btrim(COALESCE(item ->> 'department', '')), '');
      IF item_department IS NULL THEN
        RAISE EXCEPTION 'New Lounge and Store orders must identify the product department for every item.'
          USING ERRCODE = '22023';
      END IF;
      IF item_department IS DISTINCT FROM NEW.department THEN
        RAISE EXCEPTION 'Order item department does not match the selected product department.'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    product_id := NULLIF(btrim(COALESCE(item ->> 'productId', '')), '');
    IF product_id IS NULL THEN
      CONTINUE;
    END IF;

    SELECT unit, department
      INTO product_unit, product_department
      FROM public.inventory
     WHERE id = product_id;

    IF NOT FOUND
       OR product_unit <> NEW.type
       OR product_department IS DISTINCT FROM NEW.department
    THEN
      RAISE EXCEPTION 'Order item does not belong to the selected product department.'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

-- 4. Backfill existing open Lounge held bills and their matching pending Lounge master orders
UPDATE public.user_held_bills AS hb
SET
  department = 'LOUNGE',
  items = COALESCE(
    (
      SELECT jsonb_agg(
        CASE
          WHEN jsonb_typeof(elem) = 'object' THEN elem || jsonb_build_object('department', 'LOUNGE')
          ELSE elem
        END
      )
      FROM jsonb_array_elements(COALESCE(hb.items, '[]'::jsonb)) AS elem
    ),
    '[]'::jsonb
  ),
  updated_at = now()
WHERE hb.type = 'LOUNGE'
  AND (
    hb.department IS DISTINCT FROM 'LOUNGE'
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(hb.items, '[]'::jsonb)) AS elem
      WHERE COALESCE(elem ->> 'department', '') <> 'LOUNGE'
    )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(hb.items, '[]'::jsonb)) AS elem
    LEFT JOIN public.inventory AS inv ON inv.id = NULLIF(btrim(COALESCE(elem ->> 'productId', '')), '')
    WHERE NULLIF(btrim(COALESCE(elem ->> 'productId', '')), '') IS NOT NULL
      AND (inv.id IS NULL OR inv.unit <> 'LOUNGE' OR inv.department IS DISTINCT FROM 'LOUNGE')
  );

UPDATE public.orders AS o
SET
  department = 'LOUNGE',
  items = COALESCE(
    (
      SELECT jsonb_agg(
        CASE
          WHEN jsonb_typeof(elem) = 'object' THEN elem || jsonb_build_object('department', 'LOUNGE')
          ELSE elem
        END
      )
      FROM jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) AS elem
    ),
    '[]'::jsonb
  ),
  updated_at = now()
WHERE o.type = 'LOUNGE'
  AND o.status = 'PENDING'
  AND (
    o.department IS DISTINCT FROM 'LOUNGE'
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) AS elem
      WHERE COALESCE(elem ->> 'department', '') <> 'LOUNGE'
    )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) AS elem
    LEFT JOIN public.inventory AS inv ON inv.id = NULLIF(btrim(COALESCE(elem ->> 'productId', '')), '')
    WHERE NULLIF(btrim(COALESCE(elem ->> 'productId', '')), '') IS NOT NULL
      AND (inv.id IS NULL OR inv.unit <> 'LOUNGE' OR inv.department IS DISTINCT FROM 'LOUNGE')
  );

-- 5. Align public.user_held_bills RLS policies with unit-aware POS order permissions
DROP POLICY IF EXISTS "held_bills_all" ON public.user_held_bills;
DROP POLICY IF EXISTS "held_bills_select" ON public.user_held_bills;
DROP POLICY IF EXISTS "held_bills_insert" ON public.user_held_bills;
DROP POLICY IF EXISTS "held_bills_update" ON public.user_held_bills;
DROP POLICY IF EXISTS "held_bills_delete" ON public.user_held_bills;

CREATE POLICY "held_bills_select" ON public.user_held_bills
  FOR SELECT USING (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND (
        public.has_permission('orders.view_all', 'view')
        OR (
          public.has_permission('orders.view_own', 'view')
          AND (user_id = auth.uid() OR public.owns_user(cashier_uid))
        )
      )
    )
  );

CREATE POLICY "held_bills_insert" ON public.user_held_bills
  FOR INSERT WITH CHECK (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create')
      AND (user_id = auth.uid() OR public.owns_user(cashier_uid) OR public.is_management())
    )
  );

CREATE POLICY "held_bills_update" ON public.user_held_bills
  FOR UPDATE
  USING (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create')
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create')
    )
  );

CREATE POLICY "held_bills_delete" ON public.user_held_bills
  FOR DELETE USING (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create')
    )
  );

-- Also allow staff with orders.view_own (such as attendants) to view their own orders
DROP POLICY IF EXISTS "orders_select" ON public.orders;
CREATE POLICY "orders_select" ON public.orders
  FOR SELECT USING (
    public.is_admin()
    OR (
      public.is_staff()
      AND public.can_access_order_unit(type)
      AND (
        public.has_permission('orders.view_all', 'view')
        OR (public.has_permission('orders.view_own', 'view') AND public.owns_user(cashier_id))
        OR (public.current_user_role() = 'KITCHEN' AND upper(type) = 'LOUNGE' AND public.has_permission('kds.board', 'view'))
      )
    )
    OR (public.is_approved_customer() AND public.owns_user(cashier_id))
    OR (public.is_approved_customer() AND public.owns_user(customer_id))
  );

-- 6. Allow POS cashiers/supervisors with orders.create + unit access to deduct stock
--    on sale finalization, while strictly preventing stock increases or catalog edits.
CREATE OR REPLACE FUNCTION public.enforce_inventory_stock_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role'
     OR auth.uid() IS NULL
     OR public.is_admin()
  THEN
    RETURN NEW;
  END IF;

  IF NEW.stock_level IS NOT NULL
     AND OLD.stock_level IS NOT NULL
     AND NEW.stock_level > OLD.stock_level
  THEN
    RAISE EXCEPTION 'Stock level increases require administrator authorization.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_permission('inventory.edit', 'edit') THEN
    IF (to_jsonb(NEW) - ARRAY['stock_level', 'updated_at', 'updated_at_ms'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['stock_level', 'updated_at', 'updated_at_ms'])
    THEN
      RAISE EXCEPTION 'Inventory catalog edits require inventory edit permission.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS "inventory_update" ON public.inventory;
CREATE POLICY "inventory_update" ON public.inventory
  FOR UPDATE
  USING (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND unit IS NOT NULL
      AND public.has_unit_access(unit)
      AND (
        public.has_permission('inventory.edit', 'edit')
        OR public.has_permission('orders.create', 'create')
      )
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      public.is_staff()
      AND NOT public.is_kitchen()
      AND unit IS NOT NULL
      AND public.has_unit_access(unit)
      AND (
        public.has_permission('inventory.edit', 'edit')
        OR public.has_permission('orders.create', 'create')
      )
    )
  );

COMMIT;
