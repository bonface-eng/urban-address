-- Forward-only corrective migration:
-- 1. Fixes profile assigned_units based on role for proper workspace access
-- 2. Derives assigned_units from role-based mappings
-- 3. Preserves existing data while correcting missing/empty assignments
-- 4. Safe to run multiple times (idempotent)

-- ============================================================
-- 1. Derive and fix assigned_units based on role
-- ============================================================

DO $$
DECLARE
  v_role TEXT;
  v_assigned_units TEXT[];
  v_prof_count INTEGER := 0;
  v_prof_skipped INTEGER := 0;
BEGIN
  -- Loop through all non-client profiles that need assigned_units fix
  FOR v_role IN
    SELECT DISTINCT role FROM public.profiles WHERE role != 'CLIENT' AND role IS NOT NULL
  LOOP
    v_assigned_units := '{}'::TEXT[];

    -- Role-based unit assignment mapping (comprehensive coverage)
    CASE v_role
      WHEN 'CASHIER' THEN
        -- CASHIER can access all units: LOUNGE, STORE, CARWASH
        v_assigned_units := ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];
      WHEN 'MANAGER' THEN
        -- MANAGER oversees all units
        v_assigned_units := ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];
      WHEN 'SUPERVISOR' THEN
        -- SUPERVISOR has broad access across all units
        v_assigned_units := ARRAY['LOUNGE', 'STORE', 'CARWASH']::TEXT[];
      WHEN 'STOREKEEPER' THEN
        -- STOREKEEPER manages store inventory only
        v_assigned_units := ARRAY['STORE']::TEXT[];
      WHEN 'ATTENDANT' THEN
        -- ATTENDANT handles car wash services
        v_assigned_units := ARRAY['CARWASH']::TEXT[];
      WHEN 'KITCHEN' THEN
        -- KITCHEN staff work in lounge food prep
        v_assigned_units := ARRAY['LOUNGE']::TEXT[];
      ELSE
        -- Unknown role: leave assigned_units empty, skip
        v_assigned_units := '{}'::TEXT[];
        v_prof_skipped := v_prof_skipped + 1;
    END CASE;

    -- Update profiles for this role that have empty/null assigned_units
    -- Only assign if current assignment is empty or doesn't include recommended units
    UPDATE public.profiles
    SET assigned_units = v_assigned_units,
        assignment_timestamp = NOW(),
        assignment_method = 'role_based_auto_fix'
    WHERE role = v_role
      AND (assigned_units IS NULL OR array_length(assigned_units, 1) = 0);

    GET DIAGNOSTICS v_prof_count = ROW_COUNT;
    RAISE NOTICE 'Fixed assigned_units for % profiles with role %', v_prof_count, v_role;
  END LOOP;
END$$;

-- ============================================================
-- 2. Preserve existing assigned_units where already set (do not overwrite)
-- ============================================================

-- The UPDATE above ensures only profiles WITH empty assigned_units are updated.
-- Profiles with existing assignments are left unchanged, preserving their
-- current workspace access configuration. This is idempotent.

-- ============================================================
-- 3. Add migration metadata tracking
-- ============================================================

INSERT INTO public.recovery_audit (source_table, record_count, snapshot_json, notes)
SELECT
  'staff_assignments_fix'::TEXT,
  COUNT(*)::INTEGER,
  jsonb_build_object(
    'roles_fixed', (SELECT COUNT(*) FROM public.profiles WHERE role != 'CLIENT' AND assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0),
    'roles_preserved', (SELECT COUNT(*) FROM public.profiles WHERE assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0),
    'roles_skipped', (SELECT COUNT(*) FROM public.profiles WHERE role != 'CLIENT' AND assigned_units IS NOT NULL AND array_length(assigned_units, 1) > 0)
  )::jsonb,
  'Role-based assigned_units auto-fix applied'
ON CONFLICT (batch_id, source_table) DO NOTHING;

-- ============================================================
-- 4. Migration completion (using RAISE NOTICE inside DO block)
-- ============================================================

DO $$
BEGIN
  RAISE NOTICE 'staff_assignment_fix migration applied: role-based assigned_units corrected';
END$$;