-- Canonicalize only the existing business receipt settings and branch contacts
-- that already resolve to the same business number. Customer/staff numbers are
-- stored elsewhere and are intentionally untouched.
UPDATE public.settings
SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object(
  'phone', '0789622622',
  'accountNo', '035',
  'loungeAccountNo', '038'
),
updated_at_ms = (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
updated_at = now()
WHERE id = 'receipt_config'
  AND (
    data->>'phone' IS DISTINCT FROM '0789622622'
    OR data->>'accountNo' IS DISTINCT FROM '035'
    OR data->>'loungeAccountNo' IS DISTINCT FROM '038'
  );

UPDATE public.branches
SET phone = '0789622622',
    updated_by = 'SYSTEM',
    updated_at_ms = (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
    updated_at = now()
WHERE phone IS NOT NULL
  AND regexp_replace(phone, '[^0-9]', '', 'g') IN ('0789622622', '254789622622')
  AND phone IS DISTINCT FROM '0789622622';
