-- Read-only post-repair assertions for an authenticated staging test.
BEGIN READ ONLY;
SELECT p.id, p.role, p.assigned_units, p.branch_ids, p.approval_status, p.status,
       rp.permission_id, rp.access_level
FROM public.profiles p
LEFT JOIN public.role_permissions rp ON upper(rp.role_id)=upper(p.role)
WHERE upper(COALESCE(p.account_type,''))='STAFF'
  AND ((upper(p.role)='CASHIER' AND (
         ('LOUNGE'=ANY(COALESCE(p.assigned_units,'{}')) AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id=p.role AND x.permission_id='pos.lounge')) OR
         ('STORE'=ANY(COALESCE(p.assigned_units,'{}')) AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id=p.role AND x.permission_id='pos.store')) OR
         ('CARWASH'=ANY(COALESCE(p.assigned_units,'{}')) AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id=p.role AND x.permission_id='pos.carwash'))))
       OR (upper(p.role)='STOREKEEPER' AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id=p.role AND x.permission_id='pos.store'))
       OR (upper(p.role)='ATTENDANT' AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id=p.role AND x.permission_id='carwash.queue')));

SELECT 'profiles' AS entity,count(*) FROM public.profiles
UNION ALL SELECT 'orders',count(*) FROM public.orders
UNION ALL SELECT 'order_items',count(*) FROM public.order_items
UNION ALL SELECT 'carwash_jobs',count(*) FROM public.carwash_jobs;
ROLLBACK;
