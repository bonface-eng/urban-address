
-- ============================================================================
-- PRODUCTION DATA RECOVERY MIGRATION - CORRECTED VERSION 2
-- PostgreSQL / Supabase
--
-- FIXES:
--   1. Supports TEXT, UUID, and other source ID types.
--   2. Preserves original source IDs using TEXT.
--   3. Migrates previously created snapshot tables safely.
--   4. Removes UUID-only snapshot assumptions.
--   5. Uses stable batch IDs for idempotency.
--   6. Captures complete JSONB records.
--   7. Captures financial and inventory statistics.
--   8. Detects duplicate inventory descriptions.
--
-- SAFETY:
--   No UPDATE, DELETE, or deduplication of business source records.
--   Existing recovery snapshots are preserved.
-- ============================================================================

BEGIN;

-- ============================================================================
-- PHASE 1: RECOVERY AUDIT TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.recovery_audit (
    id BIGSERIAL PRIMARY KEY,
    batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    run_at_ts TIMESTAMPTZ NOT NULL DEFAULT now(),
    source_table TEXT NOT NULL,
    record_count INTEGER NOT NULL DEFAULT 0,
    snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    notes TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_recovery_audit_batch_source_idx
ON public.recovery_audit (batch_id, source_table);


-- ============================================================================
-- PHASE 2: CREATE SNAPSHOT TABLES USING TEXT IDS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.recovery_snapshot_orders (
    id TEXT NOT NULL,
    batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    json_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.recovery_snapshot_inventory (
    id TEXT NOT NULL,
    batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    json_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.recovery_snapshot_profiles (
    id TEXT NOT NULL,
    batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    json_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);


-- ============================================================================
-- PHASE 3: MIGRATE EXISTING SNAPSHOT TABLE ID TYPES
--
-- This handles tables created by the previous UUID-based migration.
-- Existing snapshot IDs are converted to text without losing their values.
-- ============================================================================

DO $$
DECLARE
    v_table TEXT;
    v_constraint TEXT;
BEGIN

    FOREACH v_table IN ARRAY ARRAY[
        'recovery_snapshot_orders',
        'recovery_snapshot_inventory',
        'recovery_snapshot_profiles'
    ]
    LOOP

        -- Remove an old single-column primary key if present.
        -- These are recovery tables, not business source tables.

        FOR v_constraint IN
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = format(
                'public.%I',
                v_table
            )::regclass
            AND contype = 'p'
        LOOP

            EXECUTE format(
                'ALTER TABLE public.%I DROP CONSTRAINT %I',
                v_table,
                v_constraint
            );

        END LOOP;


        -- Convert existing UUID or other ID types to TEXT.

        EXECUTE format(
            'ALTER TABLE public.%I
             ALTER COLUMN id TYPE TEXT USING id::TEXT',
            v_table
        );

        -- Ensure IDs cannot be null.

        EXECUTE format(
            'ALTER TABLE public.%I
             ALTER COLUMN id SET NOT NULL',
            v_table
        );

    END LOOP;

END $$;


-- ============================================================================
-- PHASE 4: ENFORCE BATCH-BASED UNIQUENESS
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_recovery_snapshot_orders_batch_idx
ON public.recovery_snapshot_orders (batch_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_recovery_snapshot_inventory_batch_idx
ON public.recovery_snapshot_inventory (batch_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_recovery_snapshot_profiles_batch_idx
ON public.recovery_snapshot_profiles (batch_id, id);


-- ============================================================================
-- PHASE 5: CAPTURE PRODUCTION STATE
-- ============================================================================

DO $$
DECLARE

    -- Keep this UUID unchanged when rerunning the same recovery migration.
    v_batch_id CONSTANT UUID :=
        '8c2a6b71-4e93-4f05-a821-7d9c3e62b410';

    v_table TEXT;
    v_count INTEGER;
    v_metrics JSONB;
    v_snapshot_count INTEGER;
    v_duplicate_count INTEGER;

    v_source_tables TEXT[] := ARRAY[
        'orders',
        'inventory',
        'profiles',
        'carwash_jobs',
        'carwash_commission_ledger'
    ];

BEGIN

    RAISE NOTICE 'Starting production recovery.';
    RAISE NOTICE 'Batch ID: %', v_batch_id;


    -- ------------------------------------------------------------------------
    -- Capture statistics for all available production source tables.
    -- JSONB extraction avoids assumptions about column naming.
    -- ------------------------------------------------------------------------

    FOREACH v_table IN ARRAY v_source_tables
    LOOP

        IF to_regclass(format('public.%I', v_table)) IS NULL THEN

            RAISE NOTICE
                'Skipping missing table: public.%',
                v_table;

            CONTINUE;

        END IF;


        EXECUTE format(
            $query$

                SELECT
                    COUNT(*)::INTEGER,

                    jsonb_build_object(

                        'total_count',
                        COUNT(*),

                        'paid_count',
                        COUNT(*) FILTER (
                            WHERE UPPER(
                                COALESCE(
                                    to_jsonb(t)->>'status',
                                    ''
                                )
                            ) = 'PAID'
                        ),

                        'unpaid_count',
                        COUNT(*) FILTER (
                            WHERE COALESCE(
                                to_jsonb(t)->>'status',
                                ''
                            ) <> ''
                            AND UPPER(
                                to_jsonb(t)->>'status'
                            ) <> 'PAID'
                        ),

                        'paid_total_kes',
                        COALESCE(
                            SUM(
                                CASE
                                    WHEN
                                        COALESCE(
                                            to_jsonb(t)->>'total',
                                            ''
                                        ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                                        AND UPPER(
                                            COALESCE(
                                                to_jsonb(t)->>'status',
                                                ''
                                            )
                                        ) = 'PAID'
                                    THEN (
                                        to_jsonb(t)->>'total'
                                    )::NUMERIC
                                    ELSE 0
                                END
                            ),
                            0
                        ),

                        'active_inventory_count',
                        COUNT(*) FILTER (
                            WHERE COALESCE(
                                to_jsonb(t)->>'archived',
                                'false'
                            ) <> 'true'
                        ),

                        'total_stock',
                        COALESCE(
                            SUM(
                                CASE
                                    WHEN COALESCE(
                                        to_jsonb(t)->>'stock_level',
                                        ''
                                    ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                                    THEN (
                                        to_jsonb(t)->>'stock_level'
                                    )::NUMERIC
                                    ELSE 0
                                END
                            ),
                            0
                        ),

                        'low_stock_count',
                        COUNT(*) FILTER (
                            WHERE
                                COALESCE(
                                    to_jsonb(t)->>'archived',
                                    'false'
                                ) <> 'true'
                                AND CASE
                                    WHEN
                                        COALESCE(
                                            to_jsonb(t)->>'stock_level',
                                            ''
                                        ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                                        AND COALESCE(
                                            to_jsonb(t)->>'min_stock',
                                            ''
                                        ) ~ '^-?[0-9]+(\.[0-9]+)?$'
                                    THEN (
                                        to_jsonb(t)->>'stock_level'
                                    )::NUMERIC <= (
                                        to_jsonb(t)->>'min_stock'
                                    )::NUMERIC
                                    ELSE FALSE
                                END
                        ),

                        'active_profile_count',
                        COUNT(*) FILTER (
                            WHERE LOWER(
                                COALESCE(
                                    to_jsonb(t)->>'status',
                                    ''
                                )
                            ) = 'active'
                        ),

                        'profiles_with_assigned_units',
                        COUNT(*) FILTER (
                            WHERE CASE
                                WHEN jsonb_typeof(
                                    to_jsonb(t)->'assigned_units'
                                ) = 'array'
                                THEN jsonb_array_length(
                                    to_jsonb(t)->'assigned_units'
                                ) > 0
                                ELSE FALSE
                            END
                        )

                    )

                FROM public.%I t

            $query$,
            v_table
        )
        INTO v_count, v_metrics;


        INSERT INTO public.recovery_audit (
            batch_id,
            source_table,
            record_count,
            snapshot_json,
            notes
        )
        VALUES (
            v_batch_id,
            v_table,
            v_count,
            v_metrics,
            'Initial production recovery state. '
            || 'Source records were not modified.'
        )
        ON CONFLICT (batch_id, source_table)
        DO NOTHING;


        RAISE NOTICE
            'Audited %: % records.',
            v_table,
            v_count;

    END LOOP;


    -- ------------------------------------------------------------------------
    -- Verify that all snapshot source tables contain an ID column.
    -- ID data types are intentionally unrestricted.
    -- ------------------------------------------------------------------------

    FOREACH v_table IN ARRAY ARRAY[
        'orders',
        'inventory',
        'profiles'
    ]
    LOOP

        IF to_regclass(format('public.%I', v_table)) IS NULL THEN
            CONTINUE;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = v_table
              AND column_name = 'id'
        ) THEN

            RAISE EXCEPTION
                'Source table public.% has no id column.',
                v_table;

        END IF;

    END LOOP;


    -- =========================================================================
    -- PHASE 6: SNAPSHOT ALL ORDERS
    -- =========================================================================

    IF to_regclass('public.orders') IS NOT NULL THEN

        INSERT INTO public.recovery_snapshot_orders (
            id,
            batch_id,
            snapshot_at,
            json_payload
        )
        SELECT
            o.id::TEXT,
            v_batch_id,
            now(),
            to_jsonb(o)
        FROM public.orders o
        WHERE o.id IS NOT NULL
        ON CONFLICT (batch_id, id)
        DO NOTHING;

        GET DIAGNOSTICS v_snapshot_count = ROW_COUNT;

        RAISE NOTICE
            'Orders: % new snapshots inserted.',
            v_snapshot_count;

    END IF;


    -- =========================================================================
    -- PHASE 7: SNAPSHOT ALL INVENTORY
    -- =========================================================================

    IF to_regclass('public.inventory') IS NOT NULL THEN

        INSERT INTO public.recovery_snapshot_inventory (
            id,
            batch_id,
            snapshot_at,
            json_payload
        )
        SELECT
            i.id::TEXT,
            v_batch_id,
            now(),
            to_jsonb(i)
        FROM public.inventory i
        WHERE i.id IS NOT NULL
        ON CONFLICT (batch_id, id)
        DO NOTHING;

        GET DIAGNOSTICS v_snapshot_count = ROW_COUNT;

        RAISE NOTICE
            'Inventory: % new snapshots inserted.',
            v_snapshot_count;

    END IF;


    -- =========================================================================
    -- PHASE 8: SNAPSHOT ALL PROFILES
    -- =========================================================================

    IF to_regclass('public.profiles') IS NOT NULL THEN

        INSERT INTO public.recovery_snapshot_profiles (
            id,
            batch_id,
            snapshot_at,
            json_payload
        )
        SELECT
            p.id::TEXT,
            v_batch_id,
            now(),
            to_jsonb(p)
        FROM public.profiles p
        WHERE p.id IS NOT NULL
        ON CONFLICT (batch_id, id)
        DO NOTHING;

        GET DIAGNOSTICS v_snapshot_count = ROW_COUNT;

        RAISE NOTICE
            'Profiles: % new snapshots inserted.',
            v_snapshot_count;

    END IF;


    -- =========================================================================
    -- PHASE 9: INVENTORY DUPLICATE DETECTION
    -- =========================================================================

    IF to_regclass('public.inventory') IS NOT NULL THEN

        SELECT COUNT(*)
        INTO v_duplicate_count
        FROM (
            SELECT
                to_jsonb(i)->>'name',
                to_jsonb(i)->>'unit',
                to_jsonb(i)->>'department',
                to_jsonb(i)->>'price'

            FROM public.inventory i

            WHERE COALESCE(
                to_jsonb(i)->>'archived',
                'false'
            ) <> 'true'

            GROUP BY
                to_jsonb(i)->>'name',
                to_jsonb(i)->>'unit',
                to_jsonb(i)->>'department',
                to_jsonb(i)->>'price'

            HAVING COUNT(*) > 1

        ) duplicates;


        INSERT INTO public.recovery_audit (
            batch_id,
            source_table,
            record_count,
            snapshot_json,
            notes
        )
        VALUES (
            v_batch_id,
            'inventory_duplicates_warning',
            v_duplicate_count,
            jsonb_build_object(
                'duplicate_groups',
                v_duplicate_count
            ),
            'Potential duplicate inventory groups. '
            || 'No source records were changed.'
        )
        ON CONFLICT (batch_id, source_table)
        DO NOTHING;


        RAISE NOTICE
            'Potential duplicate inventory groups: %.',
            v_duplicate_count;

    END IF;


    -- =========================================================================
    -- PHASE 10: FINAL SUMMARY
    -- =========================================================================

    SELECT COUNT(*)
    INTO v_snapshot_count
    FROM public.recovery_audit
    WHERE batch_id = v_batch_id;

    RAISE NOTICE '=============================================';
    RAISE NOTICE 'RECOVERY SNAPSHOT COMPLETED';
    RAISE NOTICE 'Batch ID: %', v_batch_id;
    RAISE NOTICE 'Audit entries: %', v_snapshot_count;
    RAISE NOTICE '=============================================';

END $$;


-- ============================================================================
-- PHASE 11: VERIFY AUDIT RECORDS
-- ============================================================================

SELECT
    batch_id,
    source_table,
    record_count,
    snapshot_json,
    notes,
    run_at_ts
FROM public.recovery_audit
WHERE batch_id = '8c2a6b71-4e93-4f05-a821-7d9c3e62b410'
ORDER BY source_table;


-- ============================================================================
-- PHASE 12: VERIFY INDIVIDUAL SNAPSHOTS
-- ============================================================================

SELECT
    'orders' AS source_table,
    COUNT(*) AS snapshot_count
FROM public.recovery_snapshot_orders
WHERE batch_id = '8c2a6b71-4e93-4f05-a821-7d9c3e62b410'

UNION ALL

SELECT
    'inventory',
    COUNT(*)
FROM public.recovery_snapshot_inventory
WHERE batch_id = '8c2a6b71-4e93-4f05-a821-7d9c3e62b410'

UNION ALL

SELECT
    'profiles',
    COUNT(*)
FROM public.recovery_snapshot_profiles
WHERE batch_id = '8c2a6b71-4e93-4f05-a821-7d9c3e62b410';

COMMIT;

-- ============================================================================
-- END OF CORRECTED RECOVERY MIGRATION
-- ============================================================================
