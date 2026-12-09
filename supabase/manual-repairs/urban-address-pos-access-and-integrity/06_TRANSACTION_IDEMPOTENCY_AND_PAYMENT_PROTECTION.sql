-- Read-only idempotency/payment protection preflight.
-- Do not add a uniqueness index until this preflight is clean and payment
-- references are confirmed to have the provider-specific uniqueness semantics.
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE NULLIF(trim(provider_transaction_id),'') IS NOT NULL) AS provider_tx_rows,
       count(*) FILTER (WHERE NULLIF(trim(payment_receipt),'') IS NOT NULL) AS receipt_rows,
       count(*) FILTER (WHERE status='PAID' OR payment_status='PAID') AS paid_orders,
       count(*) FILTER (WHERE payment_status='AWAITING_PAYMENT') AS awaiting_orders,
       count(*) FILTER (WHERE inventory_synced) AS inventory_synced_orders
FROM public.orders;

SELECT payment_provider, provider_transaction_id, count(*) AS copies
FROM public.orders WHERE NULLIF(trim(provider_transaction_id),'') IS NOT NULL
GROUP BY payment_provider, provider_transaction_id HAVING count(*) > 1;

SELECT payment_provider, payment_receipt, count(*) AS copies
FROM public.orders WHERE NULLIF(trim(payment_receipt),'') IS NOT NULL
GROUP BY payment_provider, payment_receipt HAVING count(*) > 1;

-- Safe implementation requires an atomic server-side checkout/payment function,
-- a persisted idempotency key, row locks for stock, provider callback verification,
-- and a tested rollback. No schema change is applied from this audit script.
ROLLBACK;
