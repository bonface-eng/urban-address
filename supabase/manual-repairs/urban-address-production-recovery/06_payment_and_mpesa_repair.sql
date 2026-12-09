-- Payment schema/idempotency inspection. No payment rows are modified.
-- Verified schema stores payment state on public.orders; there is no public.payments table.
BEGIN READ ONLY;

SELECT table_name,column_name,data_type,is_nullable,column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('orders','reconciliations','refund_requests')
  AND column_name ILIKE ANY(ARRAY['%payment%','%mpesa%','%transaction%','%checkout%','%refund%'])
ORDER BY table_name,ordinal_position;

SELECT to_regclass('public.payments') AS payments_table,
       to_regclass('public.sales') AS sales_table,
       to_regclass('public.sale_items') AS sale_items_table,
       to_regclass('public.order_items') AS order_items_table;

SELECT indexname,indexdef FROM pg_indexes
WHERE schemaname='public' AND tablename='orders'
  AND (indexdef ILIKE '%payment_ref%' OR indexdef ILIKE '%provider_transaction_id%'
       OR indexdef ILIKE '%checkout_request_id%' OR indexdef ILIKE '%merchant_request_id%')
ORDER BY indexname;

SELECT payment_provider,payment_status,count(*) AS orders,
       count(*) FILTER(WHERE provider_transaction_id IS NOT NULL) AS provider_refs
FROM public.orders GROUP BY payment_provider,payment_status ORDER BY payment_provider,payment_status;

-- M-Pesa callback verification is performed by the server route before marking an
-- order paid. Do not set payment_status=PAID from a cashier-entered reference.
ROLLBACK;
