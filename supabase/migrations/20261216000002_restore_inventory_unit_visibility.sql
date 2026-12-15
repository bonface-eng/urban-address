-- Restore the inventory unit discriminator required by Lounge, Store, Car Wash,
-- POS catalogues, inventory tabs, and report queries.
--
-- The historical inventory snapshot retained the original unit values, while
-- the live inventory table only had department. Preserve department unchanged.
BEGIN;

ALTER TABLE public.inventory
  ADD COLUMN IF NOT EXISTS unit text;

WITH snapshot_units AS (
  SELECT id, max(json_payload ->> 'unit') AS unit
  FROM public.recovery_snapshot_inventory
  WHERE batch_id = '8c2a6b71-4e93-4f05-a821-7d9c3e62b410'::uuid
  GROUP BY id
)
UPDATE public.inventory AS i
SET unit = CASE
  WHEN upper(coalesce(s.unit, '')) IN ('LOUNGE', 'STORE', 'CARWASH')
    THEN upper(s.unit)
  WHEN upper(coalesce(i.department, '')) IN ('LOUNGE', 'STORE', 'CARWASH')
    THEN upper(i.department)
  ELSE NULL
END
FROM snapshot_units AS s
WHERE s.id = i.id
  AND i.unit IS DISTINCT FROM CASE
    WHEN upper(coalesce(s.unit, '')) IN ('LOUNGE', 'STORE', 'CARWASH')
      THEN upper(s.unit)
    WHEN upper(coalesce(i.department, '')) IN ('LOUNGE', 'STORE', 'CARWASH')
      THEN upper(i.department)
    ELSE NULL
  END;

-- Include records created after the recovery snapshot. Their department field
-- contains the unit discriminator in the existing write path.
UPDATE public.inventory
SET unit = upper(department)
WHERE unit IS NULL
  AND upper(coalesce(department, '')) IN ('LOUNGE', 'STORE', 'CARWASH');

ALTER TABLE public.inventory
  DROP CONSTRAINT IF EXISTS inventory_unit_allowed_values_check;

ALTER TABLE public.inventory
  ADD CONSTRAINT inventory_unit_allowed_values_check
  CHECK (unit IS NULL OR unit IN ('LOUNGE', 'STORE', 'CARWASH'));

CREATE INDEX IF NOT EXISTS inventory_unit_archived_name_idx
  ON public.inventory (unit, archived, name);

COMMENT ON COLUMN public.inventory.unit IS
  'Business unit discriminator used by Lounge, Store, Car Wash, POS, and reports. Department remains a separate classification field.';

NOTIFY pgrst, 'reload schema';

COMMIT;
