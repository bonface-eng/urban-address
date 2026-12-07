-- Separate vehicle and carpet services while keeping legacy rows safe.
-- Existing rows receive the vehicle default. Carpet candidates are deliberately
-- not classified here; review and explicitly apply them with the migration script.

ALTER TABLE public.carwash_services
  ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT 'vehicle';

ALTER TABLE public.inventory
  ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT 'vehicle';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'carwash_services_service_type_check'
      AND conrelid = 'public.carwash_services'::regclass
  ) THEN
    ALTER TABLE public.carwash_services
      ADD CONSTRAINT carwash_services_service_type_check
      CHECK (service_type IN ('vehicle', 'carpet'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'inventory_service_type_check'
      AND conrelid = 'public.inventory'::regclass
  ) THEN
    ALTER TABLE public.inventory
      ADD CONSTRAINT inventory_service_type_check
      CHECK (service_type IN ('vehicle', 'carpet'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_carwash_services_active_type_sort
  ON public.carwash_services (is_active, service_type, sort_order, name);

CREATE INDEX IF NOT EXISTS idx_inventory_carwash_service_type
  ON public.inventory (unit, service_type, archived, name)
  WHERE unit = 'CARWASH';
