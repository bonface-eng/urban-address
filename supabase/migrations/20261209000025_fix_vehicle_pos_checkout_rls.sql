-- Permit assigned Car Wash POS staff to maintain the basic vehicle record
-- created/refreshed by checkout, without granting loyalty or admin mutation.
-- Also scope checkout and incident write policies to authenticated sessions.
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_vehicle_pos_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required for vehicle writes.'
      USING ERRCODE = '42501';
  END IF;

  -- Existing admins and staff authorized to edit the Car Wash queue keep their
  -- existing vehicle-management capability.
  IF public.is_admin()
     OR (public.is_staff() AND NOT public.is_kitchen()
       AND public.has_unit_access('CARWASH')
       AND public.has_permission('carwash.queue', 'edit')) THEN
    RETURN NEW;
  END IF;

  -- POS cashiers may maintain only the vehicle's basic descriptive fields.
  IF NOT (public.is_staff() AND NOT public.is_kitchen()
      AND public.has_unit_access('CARWASH')
      AND public.has_permission('orders.create', 'create')) THEN
    RAISE EXCEPTION 'Vehicle write is not permitted for this staff role.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS DISTINCT FROM upper(btrim(NEW.plate_number))
       OR NEW.loyalty_points IS DISTINCT FROM 0
       OR NEW.total_loyalty_spend IS DISTINCT FROM 0
       OR NEW.loyalty_customer_id IS NOT NULL
       OR NEW.loyalty_reconciled_at IS NOT NULL
       OR NEW.loyalty_reconciliation_id IS NOT NULL
       OR NEW.firebase_id IS NOT NULL THEN
      RAISE EXCEPTION 'POS vehicle creation cannot set ownership or loyalty fields.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Upserts may refresh vehicle details only. Loyalty, ownership, identity,
  -- and creation metadata must remain byte-for-byte unchanged.
  IF (to_jsonb(NEW) - ARRAY['make', 'model', 'color', 'last_seen'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['make', 'model', 'color', 'last_seen']) THEN
    RAISE EXCEPTION 'POS vehicle refresh cannot change identity or loyalty fields.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_vehicle_pos_write ON public.vehicles;
CREATE TRIGGER trg_guard_vehicle_pos_write
BEFORE INSERT OR UPDATE ON public.vehicles
FOR EACH ROW EXECUTE FUNCTION public.guard_vehicle_pos_write();

DROP POLICY IF EXISTS "vehicles_write" ON public.vehicles;
CREATE POLICY "vehicles_write" ON public.vehicles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.has_unit_access('CARWASH')
      AND (public.has_permission('orders.create', 'create')
        OR public.has_permission('carwash.queue', 'edit')))
  );

DROP POLICY IF EXISTS "vehicles_update" ON public.vehicles;
CREATE POLICY "vehicles_update" ON public.vehicles
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.has_unit_access('CARWASH')
      AND (public.has_permission('orders.create', 'create')
        OR public.has_permission('carwash.queue', 'edit')))
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.has_unit_access('CARWASH')
      AND (public.has_permission('orders.create', 'create')
        OR public.has_permission('carwash.queue', 'edit')))
  );

-- Keep the V1 checkout policy predicates and ensure the SQL Editor repair also
-- matches the repository's authenticated-only policy scope.
DROP POLICY IF EXISTS "orders_insert" ON public.orders;
CREATE POLICY "orders_insert" ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_approved_customer() AND public.owns_user(customer_id)
      AND status IN ('PENDING', 'UNPAID', 'AWAITING_PAYMENT') AND total >= 0)
  );

DROP POLICY IF EXISTS "orders_update" ON public.orders;
CREATE POLICY "orders_update" ON public.orders
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE'
      AND public.has_unit_access('LOUNGE')
      AND public.has_permission('kds.board', 'edit'))
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_staff() AND NOT public.is_kitchen()
      AND public.can_access_order_unit(type)
      AND public.has_permission('orders.create', 'create'))
    OR (public.is_kitchen() AND upper(type) = 'LOUNGE'
      AND public.has_unit_access('LOUNGE')
      AND public.has_permission('kds.board', 'edit'))
  );

DROP POLICY IF EXISTS "system_incidents_insert" ON public.system_incidents;
CREATE POLICY "system_incidents_insert" ON public.system_incidents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_signed_in()
    AND public.owns_user(user_id)
    AND status = 'OPEN'
    AND category IN ('CLIENT_ERROR', 'UNHANDLED_REJECTION', 'FIRESTORE_PERMISSION', 'SUPABASE_PERMISSION')
  );

COMMIT;
