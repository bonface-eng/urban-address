
-- ============================================================================
-- INVENTORY STOCK CHANGE AUDIT MIGRATION
-- PostgreSQL / Supabase
-- Corrected Version 3
--
-- PURPOSE:
--   1. Record inventory stock changes automatically.
--   2. Preserve old and new stock quantities.
--   3. Record who initiated each stock change where identifiable.
--   4. Support TEXT inventory IDs.
--   5. Avoid nonexistent PostgreSQL enum dependencies.
--   6. Preserve profiles.assigned_units and existing staff permissions.
--   7. Support safe repeated execution.
--
-- SAFETY:
--   - Does not modify existing inventory records.
--   - Does not modify existing profile records.
--   - Does not grant additional staff permissions.
--   - Does not delete existing audit history.
-- ============================================================================

BEGIN;

-- ============================================================================
-- PHASE 1: CREATE STOCK CHANGE AUDIT TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.inventory_stock_change (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    product_id TEXT NOT NULL,

    old_stock NUMERIC,

    new_stock NUMERIC,

    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    changed_by TEXT NOT NULL DEFAULT 'system'
);


-- ============================================================================
-- PHASE 2: ENSURE AUDIT TABLE SUPPORTS EXISTING INVENTORY ID TYPES
-- ============================================================================

-- Convert product_id to TEXT without losing existing values.

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN product_id TYPE TEXT
    USING product_id::TEXT;


-- Support integer, numeric, and other compatible stock quantities.

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN old_stock TYPE NUMERIC
    USING old_stock::NUMERIC;

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN new_stock TYPE NUMERIC
    USING new_stock::NUMERIC;


-- Ensure audit columns have appropriate defaults.

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN id SET DEFAULT gen_random_uuid();

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN changed_at SET DEFAULT NOW();

ALTER TABLE public.inventory_stock_change
    ALTER COLUMN changed_by SET DEFAULT 'system';


-- ============================================================================
-- PHASE 3: CREATE INDEXES FOR AUDIT HISTORY
-- ============================================================================

CREATE INDEX IF NOT EXISTS
    idx_inventory_stock_change_product_id
ON public.inventory_stock_change (product_id);

CREATE INDEX IF NOT EXISTS
    idx_inventory_stock_change_changed_at
ON public.inventory_stock_change (changed_at DESC);


-- ============================================================================
-- PHASE 4: CREATE STOCK CHANGE HANDLER
--
-- No public.productdepartment enum is required.
--
-- The function records stock changes only.
-- It does not change profiles.assigned_units.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_inventory_stock_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$

DECLARE

    v_changed_by TEXT;

BEGIN

    -- Only process actual stock quantity changes.

    IF NEW.stock_level IS DISTINCT FROM OLD.stock_level THEN

        -- Determine the actor responsible for the change.
        --
        -- Prefer the application's cashier identifier.
        -- Fall back to the authenticated JWT subject.
        -- Use system when no actor is available.

        v_changed_by := COALESCE(
            NULLIF(
                current_setting(
                    'app.current_cashier_uid',
                    TRUE
                ),
                ''
            ),

            NULLIF(
                current_setting(
                    'request.jwt.claim.sub',
                    TRUE
                ),
                ''
            ),

            'system'
        );


        -- Record the stock change.

        INSERT INTO public.inventory_stock_change (
            id,
            product_id,
            old_stock,
            new_stock,
            changed_at,
            changed_by
        )

        VALUES (
            gen_random_uuid(),
            NEW.id::TEXT,
            OLD.stock_level::NUMERIC,
            NEW.stock_level::NUMERIC,
            NOW(),
            v_changed_by
        );

    END IF;


    RETURN NEW;

END;
$$;


-- ============================================================================
-- PHASE 5: REPLACE EXISTING INVENTORY STOCK TRIGGER
--
-- Drop and recreate only this migration's trigger.
-- Other inventory triggers remain untouched.
-- ============================================================================

DROP TRIGGER IF EXISTS
    handle_inventory_stock_change
ON public.inventory;


CREATE TRIGGER handle_inventory_stock_change

AFTER UPDATE OF stock_level

ON public.inventory

FOR EACH ROW

WHEN (
    OLD.stock_level IS DISTINCT FROM NEW.stock_level
)

EXECUTE FUNCTION public.handle_inventory_stock_change();


-- ============================================================================
-- PHASE 6: SECURE AUDIT TABLE ACCESS
-- ============================================================================

-- Enable Row Level Security.

ALTER TABLE public.inventory_stock_change
ENABLE ROW LEVEL SECURITY;


-- Remove ordinary API-role access.

REVOKE ALL ON TABLE public.inventory_stock_change
FROM PUBLIC, anon, authenticated;


-- Allow backend service role to inspect and query audit records.

GRANT SELECT, INSERT ON TABLE public.inventory_stock_change
TO service_role;


-- Grant sequence access only if the table has an identity/serial sequence.
-- The current table uses UUID IDs, so no sequence is required.


-- ============================================================================
-- PHASE 7: VERIFY TRIGGER INSTALLATION
-- ============================================================================

DO $$

DECLARE

    v_trigger_count INTEGER;

    v_table_exists BOOLEAN;

BEGIN

    SELECT
        to_regclass('public.inventory') IS NOT NULL
    INTO v_table_exists;


    IF NOT v_table_exists THEN

        RAISE EXCEPTION
            'Migration verification failed: public.inventory does not exist.';

    END IF;


    -- Verify stock_level exists.

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'inventory'
          AND column_name = 'stock_level'
    ) THEN

        RAISE EXCEPTION
            'Migration verification failed: inventory.stock_level does not exist.';

    END IF;


    -- Verify inventory ID exists.

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'inventory'
          AND column_name = 'id'
    ) THEN

        RAISE EXCEPTION
            'Migration verification failed: inventory.id does not exist.';

    END IF;


    -- Verify exactly one matching trigger exists and is enabled.

    SELECT COUNT(*)
    INTO v_trigger_count

    FROM pg_trigger

    WHERE tgrelid = 'public.inventory'::REGCLASS
      AND tgname = 'handle_inventory_stock_change'
      AND NOT tgisinternal
      AND tgenabled <> 'D';


    IF v_trigger_count <> 1 THEN

        RAISE EXCEPTION
            'Expected one enabled inventory stock trigger, found %.',
            v_trigger_count;

    END IF;


    RAISE NOTICE
        'SUCCESS: Inventory stock-change audit trigger installed.';

    RAISE NOTICE
        'SUCCESS: TEXT-compatible inventory IDs supported.';

    RAISE NOTICE
        'SUCCESS: Stock audit table secured.';

    RAISE NOTICE
        'SUCCESS: Existing staff permissions preserved.';

END $$;


COMMIT;


-- ============================================================================
-- PHASE 8: DISPLAY MIGRATION RESULTS
-- ============================================================================

SELECT

    'inventory_stock_change' AS audit_table,

    COUNT(*) AS existing_audit_records

FROM public.inventory_stock_change;


SELECT

    tgname AS trigger_name,

    tgenabled AS trigger_status,

    pg_get_triggerdef(oid) AS trigger_definition

FROM pg_trigger

WHERE tgrelid = 'public.inventory'::REGCLASS

  AND tgname = 'handle_inventory_stock_change'

  AND NOT tgisinternal;


-- ============================================================================
-- END OF INVENTORY STOCK CHANGE MIGRATION
-- ============================================================================
