# Carwash service type rollout

`service_type` separates the existing vehicle and carpet service catalogs. The migration adds the field to `public.carwash_services` and `public.inventory`, defaults existing and future rows to `vehicle`, enforces `vehicle | carpet`, and adds lookup indexes. It does not rename, delete, or rewrite existing service or sales records.

## Deploy order

Apply the schema migration before deploying the app code to production:

```sh
npx supabase db push
```

The migration path is `supabase/migrations/20261207000017_carwash_service_types.sql`. It assigns the safe default `vehicle` to historical rows. It intentionally does not infer carpet types from names or categories.

## Review and classify carpet candidates

First run the read-only review. It prints matching `carwash_services` rows and legacy `CARWASH` inventory rows, with IDs and current types:

```sh
node scripts/migrate-carwash-service-types.mjs
```

The project root `.env` or `.env.local` must contain `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The script does not print credentials. Compare the output with the candidate review list and verify every record before explicitly choosing to classify candidates. No rows are changed by the default command.

The imported Car Wash source manifest contains these 19 preliminary candidates. Repeated names may be separate inventory records with different IDs, so review the ID and price as well as the name:

| Source ID | Name | Category | Price (KES) |
| --- | --- | --- | ---: |
| `DFDkiQN99YGY0m1HzmVA` | CARPET | Carpets and Rugs | 800 |
| `dDm46UOays8RMiV5hWTl` | CARPET | Carpets and Rugs | 700 |
| `mL3gyX9VZyeUeozj1Rgg` | CARPET | Carpets and Rugs | 600 |
| `sUmNqYznB2QFQAcEdYkB` | CARPET | Carpets and Rugs | 1,200 |
| `zk3ES7vObCaMHepkTMjJ` | CARPET | Carpets and Rugs | 1,100 |
| `3PDbJm7H3nBycDg8aWzF` | CARPET | Carpets and Rugs | 900 |
| `HHzd9iNtpcKWNseAm6qU` | CARPET | Carpets and Rugs | 1,500 |
| `PLcVNjUjSPST6VrmAhXL` | CARPET | Special | 500 |
| `PP9PM6JMQrFUKtLNKPBu` | CARPET | Special | 400 |
| `UgUeSQx5enpVSe2ah8Cr` | CARPET | Special | 1,000 |
| `pf6jLVzcTQlJIZdZuIq1` | CARPET | Carpets and Rugs | 1,400 |
| `ASm4yGYZ74T6rCgINfzc` | CARPET 2*6 | Carpets and Rugs | 400 |
| `nah9RvUIQMurczzEzKPr` | CARPET 3*5 | Wash | 500 |
| `LA3Ppyex1D4OYNtNqJjj` | CARPET 4*6 | Wash | 600 |
| `8soVfUTaSXBQwsvMlqLp` | CARPET 5*8 | Wash | 700 |
| `vTDlkniJoyEElxoZkHZu` | CARPET 6*9 | Wash | 1,000 |
| `ClG3aivIIntV01HBQOBa` | CARPET 7*10 | Wash | 1,000 |
| `hXMqJegIpxVOSzi6182Q` | CARPET 8*10 | Wash | 1,200 |
| `1oiWN21VUstuqTAlZ2zg` | CARPET 9*12 | Wash | 1,300 |

These are only source-manifest candidates, not proof of current production rows. Use the database dry-run output for the final live review before opting in.

After review, the one-command opt-in is:

```sh
node scripts/migrate-carwash-service-types.mjs --apply-reviewed-carpet-candidates
```

Before the first update, this exports the complete affected service rows to an ignored `migration-output/carwash-service-type-backup-<timestamp>.json` file. Updates only set `service_type = 'carpet'`; rerunning is safe and changes only candidates not already classified as carpet. If any update fails, the error reports where the backup was written.

## Rollback

To restore candidate rows from a backup:

```sh
node scripts/migrate-carwash-service-types.mjs --restore=migration-output/carwash-service-type-backup-<timestamp>.json
```

To remove the schema after restoring any classifications, execute this SQL manually only if the app has been rolled back and no newer data depends on the field:

```sql
DROP INDEX IF EXISTS public.idx_carwash_services_active_type_sort;
DROP INDEX IF EXISTS public.idx_inventory_carwash_service_type;
ALTER TABLE public.carwash_services DROP CONSTRAINT IF EXISTS carwash_services_service_type_check;
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_service_type_check;
ALTER TABLE public.carwash_services DROP COLUMN IF EXISTS service_type;
ALTER TABLE public.inventory DROP COLUMN IF EXISTS service_type;
```

Dropping the columns removes the saved classification. Do not run the rollback after using the feature without first exporting or restoring the type assignments.
