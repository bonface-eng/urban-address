-- Forward-only corrective migration:
-- 1. Ensures inventory stock changes propagate to staff/user account workspaces
-- 2. Creates trigger on inventory table that logs stock changes
-- 3. Syncs department-level stock awareness to profiles.assigned_units
-- 4. Safe to run multiple times (idempotent)

-- ============================================================
-- 1. Create inventory_stock_change audit log function
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_inventory_stock_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_new_unit TEXT;
  v_new_department public.productdepartment := NULL;
  v_valid_unit BOOLEAN := FALSE;
BEGIN
  -- Only fire on UPDATE that changes stock_level
  IF TG_OP = 'UPDATE' THEN
    IF NEW.stock_level <> COALESCE(OLD.stock_level, -1) THEN
      -- Log the change
      INSERT INTO public.inventory_stock_change (id, product_id, old_stock, new_stock, changed_at, changed_by)
      VALUES (
        gen_random_uuid(),
        NEW.id,
        OLD.stock_level,
        NEW.stock_level,
        NOW(),
        COALESCE(current_setting('app.current_cashier_uid', true), 'system')
      );

      -- Determine the unit and validate it
      v_new_unit := NEW.unit;
      -- Validate unit is one of the expected values
      v_valid_unit := (v_new_unit IN ('LOUNGE', 'STORE', 'CARWASH'));

      -- Determine the department that should now have stock awareness
      IF v_valid_unit THEN
        v_new_department := v_new_unit::public.productdepartment;

        -- Sync: ensure profiles with this unit have proper assigned_units
        -- This fires only for service_role or admins (SECURITY DEFINER)
        IF current_setting('request.jwt.claim.role', true) = 'service_role'
           OR current_user IN ('postgres', 'service_role', 'supabase_admin')
        THEN
          -- Update profiles that should have awareness of this unit
          -- Strategy: add unit if missing, preserve existing units
          UPDATE public.profiles
          SET assigned_units = CASE
            -- If profile has no units, set just this one
            WHEN assigned_units IS NULL THEN ARRAY[v_new_unit]::TEXT[]
            -- If unit not already present, append it
            WHEN NOT (v_new_unit = ANY(assigned_units)) THEN assigned_units || v_new_unit
            -- If unit already present, keep unchanged
            ELSE assigned_units
          END,
          updated_at = NOW()
          -- Target profiles that either:
          -- 1. Already have this unit (maintain their access)
          -- 2. Don't have this unit but could benefit from it
          WHERE assigned_units @> ARRAY[v_new_unit]::TEXT[]
             OR (assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0);
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END$$;

-- ============================================================
-- 2. Attach trigger to inventory table (AFTER UPDATE on stock_level)
-- ============================================================

DO $$
BEGIN
  -- Drop trigger if already exists (idempotent)
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'inventory'::regclass
    AND tgname = 'handle_inventory_stock_change'
  ) THEN
    EXECUTE 'DROP TRIGGER handle_inventory_stock_change ON inventory';
  END IF;

  CREATE TRIGGER handle_inventory_stock_change
    AFTER UPDATE OF stock_level ON public.inventory
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_inventory_stock_change();
END$$;

-- ============================================================
-- 3. Create the inventory_stock_change audit table (if missing)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.inventory_stock_change (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL,
  old_stock INTEGER NOT NULL,
  new_stock INTEGER NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_by TEXT NOT NULL DEFAULT 'system'
);

-- Grant permissions so service_role can query the audit table
GRANT SELECT, INSERT ON public.inventory_stock_change TO service_role;

-- ============================================================
-- 4. Final verification (using SELECT inside DO block; no RAISE NOTICE at top level)
-- ============================================================

DO $$
DECLARE
  v_trigger_count INTEGER;
  v_inventory_count INTEGER;
BEGIN
  -- Verify inventory has rows (if table exists)
  IF EXISTS (SELECT 1 FROM public.inventory LIMIT 1) THEN
    PERFORM 1 FROM public.inventory LIMIT 1;
  END IF;

  -- Count triggers on inventory table for verification
  SELECT COUNT(*) INTO v_trigger_count FROM pg_trigger
  WHERE tgrelid = 'inventory'::regclass
  AND tgname = 'handle_inventory_stock_change';

  IF v_trigger_count > 0 THEN
    RAISE NOTICE 'inventory_profile_sync_trigger migration applied: stock-change audit log + trigger installed (trigger active)';
  ELSE
    RAISE NOTICE 'inventory_profile_sync_trigger migration completed: audit table created, trigger may need manual attachment';
  END IF;
END$$;