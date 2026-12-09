-- Read-only reconciliation queue. Candidate rows require human review against
-- provider statements, inventory evidence, receipts, refunds and audit history.
-- No update/delete/refund/stock adjustment is performed by this script.
BEGIN READ ONLY;
WITH repeated_provider_refs AS (
  SELECT payment_provider, provider_transaction_id, array_agg(id ORDER BY paid_at NULLS LAST, created_at) AS order_ids,
         count(*) AS copies
  FROM public.orders
  WHERE NULLIF(trim(provider_transaction_id),'') IS NOT NULL
  GROUP BY payment_provider, provider_transaction_id HAVING count(*) > 1
)
SELECT 'PROVIDER_TRANSACTION_REFERENCE' AS issue, payment_provider::text AS provider,
       provider_transaction_id AS reference, copies, order_ids
FROM repeated_provider_refs
UNION ALL
SELECT 'PAYMENT_RECEIPT_REFERENCE', payment_provider::text,
       payment_receipt, count(*), array_agg(id ORDER BY paid_at NULLS LAST, created_at)
FROM public.orders
WHERE NULLIF(trim(payment_receipt),'') IS NOT NULL
GROUP BY payment_provider, payment_receipt HAVING count(*) > 1
ORDER BY issue, reference;

-- Negative stock is reported for stock reconciliation, never reset here.
SELECT id, name, unit, branch_id, stock_level, updated_at
FROM public.inventory WHERE stock_level < 0 ORDER BY unit, name;
ROLLBACK;
