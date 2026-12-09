-- Read-only duplicate/collision audit grounded in actual orders schema.
BEGIN READ ONLY;
-- Orders are keyed by id; repeated identical orders are only candidates and are
-- intentionally not labeled duplicates based on matching totals/items alone.
SELECT type, cashier_id, customer_id, total, payment_method, payment_status,
       date_trunc('minute', to_timestamp(timestamp_ms/1000.0)) AS minute_bucket,
       count(*) AS candidate_count, array_agg(id ORDER BY timestamp_ms) AS order_ids
FROM public.orders
WHERE timestamp_ms IS NOT NULL
GROUP BY type, cashier_id, customer_id, total, payment_method, payment_status,
         date_trunc('minute', to_timestamp(timestamp_ms/1000.0))
HAVING count(*) > 1
ORDER BY candidate_count DESC, minute_bucket DESC;

SELECT payment_provider, provider_transaction_id, count(*) AS row_count,
       array_agg(id ORDER BY timestamp_ms) AS order_ids
FROM public.orders
WHERE NULLIF(trim(provider_transaction_id),'') IS NOT NULL
GROUP BY payment_provider, provider_transaction_id HAVING count(*) > 1;

SELECT payment_provider, payment_receipt, count(*) AS row_count,
       array_agg(id ORDER BY timestamp_ms) AS order_ids
FROM public.orders
WHERE NULLIF(trim(payment_receipt),'') IS NOT NULL
GROUP BY payment_provider, payment_receipt HAVING count(*) > 1;

SELECT order_id, item_index, product_id, name, quantity, price, count(*) AS row_count,
       array_agg(id::text) AS line_item_ids
FROM public.order_items
GROUP BY order_id, item_index, product_id, name, quantity, price
HAVING count(*) > 1
ORDER BY row_count DESC, order_id;

SELECT j.order_id, count(*) AS jobs, array_agg(j.id ORDER BY j.timestamp_ms) AS job_ids
FROM public.carwash_jobs j WHERE j.order_id IS NOT NULL
GROUP BY j.order_id HAVING count(*) > 1;
ROLLBACK;
