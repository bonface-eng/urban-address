-- Read-only staff role, identity, unit and permission audit.
BEGIN READ ONLY;
SELECT p.id AS auth_uuid, p.display_name, p.email, p.role, p.account_type,
       p.approval_status, p.status, p.disabled,
       p.assigned_units, p.branch_ids, p.active_branch_id,
       COALESCE(jsonb_object_agg(rp.permission_id, rp.access_level)
         FILTER (WHERE rp.permission_id IS NOT NULL), '{}'::jsonb) AS role_permissions
FROM public.profiles p
LEFT JOIN public.role_permissions rp ON upper(rp.role_id)=upper(p.role)
WHERE upper(COALESCE(p.account_type,''))='STAFF'
GROUP BY p.id
ORDER BY lower(p.display_name), p.id;

-- Pending requests are requests, not active role assignments.
SELECT id AS auth_uuid, display_name, email, role, requested_role,
       requested_units, approval_status, status
FROM public.profiles
WHERE upper(COALESCE(account_type,''))='STAFF'
  AND lower(COALESCE(approval_status,''))='pending'
ORDER BY created_at_ms;
ROLLBACK;
