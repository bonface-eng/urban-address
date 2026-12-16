-- Atomic POS hold (idempotent). Forward-only migration; apply only after review.
-- Prevents partial hold state by writing master order + held bill in one DB transaction.
-- Idempotency: same (cashier_uid, hold_request_id) returns existing row.
create or replace function public.hold_pos_bill(
  p_cashier_uid text,
  p_hold_request_id text,
  p_order jsonb,
  p_user_id uuid default null
) returns jsonb
language plpgsql
security invoker
as $$
declare
  v_existing text;
  v_order_id text;
begin
  if p_cashier_uid is null or length(trim(p_cashier_uid)) = 0 then
    raise exception 'cashier_uid required';
  end if;
  if p_hold_request_id is null or length(trim(p_hold_request_id)) = 0 then
    raise exception 'hold_request_id required';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'order payload required';
  end if;

  -- Idempotent: if this logical hold already exists for this cashier, return it.
  select id into v_existing
  from public.user_held_bills
  where id = p_hold_request_id and cashier_uid = p_cashier_uid
  limit 1;
  if v_existing is not null then
    return jsonb_build_object('id', v_existing, 'status', 'EXISTING');
  end if;

  v_order_id := p_hold_request_id;

  insert into public.orders (
    id, firebase_id, type, department, job_type, status, prep_status, total, discount, tip, tax,
    payment_method, cashier_id, cashier_name, terminal_id, terminal_name, register_session_id,
    commission, customer_id, customer_name, customer_phone, branch_id, branch_name,
    items, plate_number, vehicle_make, vehicle_model, vehicle_color, table_number,
    attendant_id, attendant_name, carpet_dimensions, timestamp_ms, raw_data
  ) values (
    v_order_id,
    p_hold_request_id,
    p_order->>'type',
    p_order->>'department',
    p_order->>'jobType',
    coalesce(p_order->>'status','PENDING'),
    p_order->>'prepStatus',
    coalesce((p_order->>'total')::numeric,0),
    coalesce((p_order->>'discount')::numeric,0),
    coalesce((p_order->>'tip')::numeric,0),
    coalesce((p_order->>'tax')::numeric,0),
    p_order->>'paymentMethod',
    p_order->>'cashierId',
    p_order->>'cashierName',
    p_order->>'terminalId',
    p_order->>'terminalName',
    p_order->>'registerSessionId',
    coalesce((p_order->>'commission')::numeric,0),
    p_order->>'customerId',
    p_order->>'customerName',
    p_order->>'customerPhone',
    p_order->>'branchId',
    p_order->>'branchName',
    coalesce(p_order->'items','[]'::jsonb),
    p_order->>'plateNumber',
    p_order->>'vehicleMake',
    p_order->>'vehicleModel',
    p_order->>'vehicleColor',
    p_order->>'tableNumber',
    p_order->>'attendantId',
    p_order->>'attendantName',
    p_order->>'carpetDimensions',
    coalesce((p_order->>'timestamp')::bigint, (extract(epoch from now())*1000)::bigint),
    jsonb_build_object('holdRequestId', p_hold_request_id)
  )
  on conflict (id) do nothing;

  insert into public.user_held_bills (
    id, firebase_id, user_id, cashier_uid, type, department, job_type, status, prep_status, total, discount, tip, tax,
    payment_method, cashier_id, cashier_name, terminal_id, terminal_name, register_session_id,
    commission, customer_id, customer_name, customer_phone, branch_id, branch_name,
    items, plate_number, vehicle_make, vehicle_model, vehicle_color, table_number,
    attendant_id, attendant_name, carpet_dimensions, timestamp_ms, raw_data
  ) values (
    v_order_id,
    p_hold_request_id,
    p_user_id,
    p_cashier_uid,
    p_order->>'type',
    p_order->>'department',
    p_order->>'jobType',
    coalesce(p_order->>'status','PENDING'),
    p_order->>'prepStatus',
    coalesce((p_order->>'total')::numeric,0),
    coalesce((p_order->>'discount')::numeric,0),
    coalesce((p_order->>'tip')::numeric,0),
    coalesce((p_order->>'tax')::numeric,0),
    p_order->>'paymentMethod',
    p_order->>'cashierId',
    p_order->>'cashierName',
    p_order->>'terminalId',
    p_order->>'terminalName',
    p_order->>'registerSessionId',
    coalesce((p_order->>'commission')::numeric,0),
    p_order->>'customerId',
    p_order->>'customerName',
    p_order->>'customerPhone',
    p_order->>'branchId',
    p_order->>'branchName',
    coalesce(p_order->'items','[]'::jsonb),
    p_order->>'plateNumber',
    p_order->>'vehicleMake',
    p_order->>'vehicleModel',
    p_order->>'vehicleColor',
    p_order->>'tableNumber',
    p_order->>'attendantId',
    p_order->>'attendantName',
    p_order->>'carpetDimensions',
    coalesce((p_order->>'timestamp')::bigint, (extract(epoch from now())*1000)::bigint),
    jsonb_build_object('holdRequestId', p_hold_request_id)
  )
  on conflict (id) do nothing;

  return jsonb_build_object('id', v_order_id, 'status', 'CREATED');
end;
$$;
