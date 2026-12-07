-- Classify existing carpet catalogue rows after the service_type column has
-- been introduced. The name/category signals are explicit in the catalogue;
-- prices, names, identifiers, and transaction history are left unchanged.
UPDATE public.carwash_services
SET service_type = 'carpet', updated_at = now()
WHERE service_type IS DISTINCT FROM 'carpet'
  AND (
    name ~* '(carpet|rug|mats?)([^[:alnum:]]|$)'
    OR category ~* 'carpets and rugs'
  );

UPDATE public.inventory
SET service_type = 'carpet', updated_at_ms = (extract(epoch FROM now()) * 1000)::bigint
WHERE unit = 'CARWASH'
  AND service_type IS DISTINCT FROM 'carpet'
  AND (
    name ~* '(carpet|rug|mats?)([^[:alnum:]]|$)'
    OR category ~* 'carpets and rugs'
  );
