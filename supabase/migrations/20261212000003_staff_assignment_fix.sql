
-- ============================================================================
-- STAFF PROFILE ASSIGNMENT CORRECTIVE MIGRATION
-- PostgreSQL / Supabase
--
-- PURPOSE:
--   1. Repair missing or empty assigned_units based on staff role.
--   2. Preserve existing non-empty assignments.
--   3. Avoid nonexistent assignment_timestamp columns.
--   4. Avoid nonexistent assignment_method columns.
--   5. Record migration statistics in recovery_audit.
--   6. Support safe repeated execution.
--
-- SAFETY:
--   - Does not delete profiles.
--   - Does not change user roles.
--   - Does not overwrite existing non-empty assignments.
--   - Does not modify authentication accounts.
--   - Does not grant permissions through SQL policies.
-- ============================================================================

BEGIN;

-- ============================================================================
-- PHASE 1: VERIFY REQUIRED PROFILE COLUMN
-- ============================================================================

DO $$
BEGIN

    IF to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION 'Required table public.profiles does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'role'
    ) THEN
        RAISE EXCEPTION 'Required column profiles.role does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'assigned_units'
    ) THEN
        RAISE EXCEPTION 'Required column profiles.assigned_units does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'id'
    ) THEN
        RAISE EXCEPTION 'Required column profiles.id does not exist.';
    END IF;

END $$;


-- ============================================================================
-- PHASE 2: ENSURE RECOVERY AUDIT TABLE EXISTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.recovery_audit (
    id BIGSERIAL PRIMARY KEY,
    batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    run_at_ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source_table TEXT NOT NULL,
    record_count INTEGER NOT NULL DEFAULT 0,
    snapshot_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    notes TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS
    uq_recovery_audit_batch_source_idx
ON public.recovery_audit (batch_id, source_table);


-- ============================================================================
-- PHASE 3: ROLE-BASED ASSIGNMENT REPAIR
--
-- Only profiles with NULL or empty assigned_units are updated.
-- Existing assignments are preserved.
-- ============================================================================

DO $$
DECLARE

    v_batch_id CONSTANT UUID :=
        '8c2a6b71-4e93-4f05-a821-7d9c3e62b410';

    v_role TEXT;

    v_assigned_units TEXT[];

    v_updated INTEGER := 0;

    v_total_updated INTEGER := 0;

    v_total_skipped INTEGER := 0;

    v_total_preserved INTEGER := 0;

    v_role_count INTEGER := 0;

BEGIN

    RAISE NOTICE 'Starting staff assignment correction.';


    -- Count profiles whose existing assignments will be preserved.

    SELECT COUNT(*)::INTEGER
    INTO v_total_preserved
    FROM public.profiles
    WHERE assigned_units IS NOT NULL
      AND cardinality(assigned_units) > 0;


    -- Process each distinct non-client role.

    FOR v_role IN

        SELECT DISTINCT UPPER(TRIM(role::TEXT))
        FROM public.profiles
        WHERE role IS NOT NULL
          AND UPPER(TRIM(role::TEXT)) <> 'CLIENT'

    LOOP

        v_assigned_units := '{}'::TEXT[];

        v_role_count := 0;


        -- ------------------------------------------------------------
        -- ROLE-BASED WORKSPACE MAPPING
        -- ------------------------------------------------------------

        CASE v_role

            WHEN 'CASHIER' THEN

                v_assigned_units :=
                    ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];


            WHEN 'MANAGER' THEN

                v_assigned_units :=
                    ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];


            WHEN 'SUPERVISOR' THEN

                v_assigned_units :=
                    ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];


            WHEN 'STOREKEEPER' THEN

                v_assigned_units :=
                    ARRAY['STORE']::TEXT[];


            WHEN 'ATTENDANT' THEN

                v_assigned_units :=
                    ARRAY['CARWASH']::TEXT[];


            WHEN 'KITCHEN' THEN

                v_assigned_units :=
                    ARRAY['LOUNGE']::TEXT[];


            ELSE

                -- Unknown roles are not automatically assigned.
                v_total_skipped := v_total_skipped + 1;

                RAISE NOTICE
                    'Skipped unsupported role: %',
                    v_role;

                CONTINUE;

        END CASE;


        -- ------------------------------------------------------------
        -- UPDATE ONLY MISSING OR EMPTY ASSIGNMENTS
        -- ------------------------------------------------------------

        UPDATE public.profiles

        SET assigned_units = v_assigned_units

        WHERE UPPER(TRIM(role::TEXT)) = v_role

          AND (
              assigned_units IS NULL
              OR cardinality(assigned_units) = 0
          );


        GET DIAGNOSTICS v_updated = ROW_COUNT;


        v_total_updated :=
            v_total_updated + v_updated;


        RAISE NOTICE
            'Role %: % profiles assigned units %',
            v_role,
            v_updated,
            v_assigned_units;

    END LOOP;


    -- ------------------------------------------------------------
    -- COUNT REMAINING CLIENT AND UNSUPPORTED ROLE PROFILES
    -- ------------------------------------------------------------

    SELECT COUNT(*)::INTEGER
    INTO v_total_skipped
    FROM public.profiles
    WHERE
        role IS NULL
        OR UPPER(TRIM(role::TEXT)) = 'CLIENT'
        OR UPPER(TRIM(role::TEXT)) NOT IN (
            'CASHIER',
            'MANAGER',
            'SUPERVISOR',
            'STOREKEEPER',
            'ATTENDANT',
            'KITCHEN',
            'CLIENT'
        );


    -- ------------------------------------------------------------
    -- RECORD MIGRATION AUDIT
    -- ------------------------------------------------------------

    INSERT INTO public.recovery_audit (
        batch_id,
        source_table,
        record_count,
        snapshot_json,
        notes
    )

    VALUES (

        v_batch_id,

        'staff_assignments_fix',

        v_total_updated,

        jsonb_build_object(

            'profiles_updated',
            v_total_updated,

            'profiles_preserved',
            v_total_preserved,

            'profiles_skipped',
            v_total_skipped,

            'role_mapping',
            jsonb_build_object(
                'CASHIER',
                ARRAY['LOUNGE', 'STORE', 'CARWASH'],

                'MANAGER',
                ARRAY['LOUNGE', 'STORE', 'CARWASH'],

                'SUPERVISOR',
                ARRAY['LOUNGE', 'STORE', 'CARWASH'],

                'STOREKEEPER',
                ARRAY['STORE'],

                'ATTENDANT',
                ARRAY['CARWASH'],

                'KITCHEN',
                ARRAY['LOUNGE']
            )

        ),

        'Role-based assignment repair. '
        || 'Only previously NULL or empty assigned_units were updated. '
        || 'Existing non-empty assignments were preserved.'

    )

    ON CONFLICT (batch_id, source_table)

    DO NOTHING;


    RAISE NOTICE '=============================================';
    RAISE NOTICE 'STAFF ASSIGNMENT CORRECTION COMPLETED';
    RAISE NOTICE 'Profiles updated: %', v_total_updated;
    RAISE NOTICE 'Profiles preserved: %', v_total_preserved;
    RAISE NOTICE 'Profiles skipped: %', v_total_skipped;
    RAISE NOTICE '=============================================';

END $$;


COMMIT;


-- ============================================================================
-- PHASE 4: VERIFY STAFF ASSIGNMENTS
-- ============================================================================

SELECT

    role,

    COUNT(*) AS total_profiles,

    COUNT(*) FILTER (
        WHERE assigned_units IS NULL
    ) AS null_assignments,

    COUNT(*) FILTER (
        WHERE assigned_units IS NOT NULL
          AND cardinality(assigned_units) = 0
    ) AS empty_assignments,

    COUNT(*) FILTER (
        WHERE assigned_units IS NOT NULL
          AND cardinality(assigned_units) > 0
    ) AS assigned_profiles

FROM public.profiles

GROUP BY role

ORDER BY role;


-- ============================================================================
-- PHASE 5: DISPLAY RECOVERY AUDIT
-- ============================================================================

SELECT

    batch_id,

    source_table,

    record_count,

    snapshot_json,

    notes,

    run_at_ts

FROM public.recovery_audit

WHERE batch_id =
    '8c2a6b71-4e93-4f05-a821-7d9c3e62b410'

AND source_table = 'staff_assignments_fix';


-- ============================================================================
-- END OF STAFF ASSIGNMENT CORRECTIVE MIGRATION
-- ============================================================================
