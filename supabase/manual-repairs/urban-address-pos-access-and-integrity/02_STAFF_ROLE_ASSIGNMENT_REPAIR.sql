-- No automatic role repair is safe without authoritative approval/assignment data.
-- This script reports missing role mappings. Resolve the intended role from
-- staff_account_audit or an approved HR/admin source, then use the existing
-- decide_staff_access workflow for pending requests or adminUpdateStaff for an
-- active profile. Do not update Auth metadata as a substitute for profiles.role.
BEGIN READ ONLY;
SELECT p.id AS auth_uuid, p.display_name, p.email, p.role,
       p.requested_role, p.assigned_units, p.branch_ids,
       p.approval_status, p.status,
       CASE WHEN p.role IN ('CLIENT','') OR p.role IS NULL THEN 'REVIEW_ROLE'
            WHEN NOT EXISTS (SELECT 1 FROM public.roles r WHERE upper(r.id)=upper(p.role)) THEN 'ROLE_DEFINITION_MISSING'
            ELSE 'ROLE_DEFINITION_PRESENT' END AS role_check,
       CASE WHEN upper(p.role)='CASHIER' AND cardinality(COALESCE(p.assigned_units,'{}'))=0 THEN 'REVIEW_UNITS'
            WHEN upper(p.role)='STOREKEEPER' AND NOT ('STORE'=ANY(COALESCE(p.assigned_units,'{}'))) THEN 'REVIEW_STORE_UNIT'
            WHEN upper(p.role)='ATTENDANT' AND NOT ('CARWASH'=ANY(COALESCE(p.assigned_units,'{}'))) THEN 'REVIEW_CARWASH_UNIT'
            WHEN upper(p.role)='KITCHEN' AND NOT ('LOUNGE'=ANY(COALESCE(p.assigned_units,'{}'))) THEN 'REVIEW_LOUNGE_UNIT'
            ELSE 'UNIT_CHECK_OK' END AS unit_check
FROM public.profiles p
WHERE upper(COALESCE(p.account_type,''))='STAFF'
ORDER BY p.id;
ROLLBACK;
