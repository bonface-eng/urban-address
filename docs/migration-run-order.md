# Urban Auto Express — Exact Migration Execution Order

**Rule:** Run migrations **strictly from `supabase/migrations/` in ascending filename order**. Never execute `.sql` files from `migration-output/`, `supabase/_archive/`, or `supabase/manual-repairs/` as part of deployment.

Every file in `supabase/migrations/` is transactional (`BEGIN; ... COMMIT;` or atomic single-transaction in Supabase SQL Editor / CLI) and idempotent so it runs safely whether your Supabase instance is blank, partially migrated, or already live with production data.

---

## Step 0 — Read-Only Preflight (Run First)

- Execute [`db/preflight.sql`](../db/preflight.sql) in the Supabase SQL Editor.
- Inspect:
  1. Which migrations/objects already exist (`supabase_migrations.schema_migrations`, columns, triggers).
  2. Duplicate `(unit, lower(name), coalesce(size, ''))` inventory rows (notably `STORE | cosmopolitan` and up to 6 other `16` source groups), with their existing order / held-bill references.
  3. Any rows in `orders` or `user_held_bills` with non-matching `department` values.
  4. Whether `carwash_jobs.commission_verified` and `carwash_commission_ledger` already exist.

---

## Step 1 — Ordered Migration Chain (`01` through `31`)

> **Important:** If an earlier baseline migration (`01`–`11`, `15`–`21`, `23`–`30`) is already recorded in `supabase_migrations.schema_migrations` via Supabase CLI, `supabase db push` skips already-recorded versions automatically. When re-running manually in the Supabase SQL Editor, follow the table below.

| Order | File | Kind | Purpose & Expected Outcome |
|---:|---|---|---|
| 1 | `supabase/migrations/20260101000001_schema.sql` | Baseline Schema (Re-runnable DDL) | Creates core 55 tables (`inventory`, `orders`, `carwash_jobs`, `profiles`, etc.), constraints, indexes. |
| 2 | `supabase/migrations/20260101000002_functions_and_triggers.sql` | Functions/Triggers (Re-runnable) | Installs helper functions, auth profile trigger, `sync_order_items()` revision logic. |
| 3 | `supabase/migrations/20260101000003_rls_policies.sql` | Security/RLS (Re-runnable) | Enables RLS and baseline policies across tables. |
| 4 | `supabase/migrations/20260101000004_storage_buckets.sql` | Storage (Re-runnable) | Ensures Supabase storage buckets and policies exist. |
| 5 | `supabase/migrations/20260101000005_seed_data.sql` | Seed (Idempotent) | Seeds deterministic settings & default branches (`URBAN AUTO EXPRESS`). |
| 6 | `supabase/migrations/20260101000007_grants.sql` | Grants (Re-runnable) | Grants table/function privileges to `anon` and `authenticated`. |
| 7 | `supabase/migrations/20261127000008_remove_email_verification.sql` | One-time / Re-runnable | Removes daily email verification OTP dependency on `handle_new_user`. |
| 8 | `supabase/migrations/20261127000009_admin_full_access.sql` | Re-runnable RLS | Ensures full admin RLS policies across business tables. |
| 9 | `supabase/migrations/20261127000010_remove_admin_verification.sql` | One-time / Re-runnable | Removes daily admin OTP verification helper requirement. |
| 10 | `supabase/migrations/20261127000011_user_role_management.sql` | Re-runnable | Dynamic roles, `has_permission()`, user lifecycle helpers. |
| 11 | `supabase/migrations/20261128000012_inventory_schema_and_catalogue.sql` | **Repaired (Re-runnable)** | Makes `price`/`stock_level` nullable; adds metadata columns; non-destructively deduplicates active `(unit, lower(name), coalesce(size, ''))` rows into `inventory_dedup_audit` (archives losers, zero `DELETE`s); builds partial index `inventory_unit_name_size_uidx WHERE archived = false`; creates `price_history` & `public_catalogue`. |
| 12 | `supabase/migrations/20261128000013_import_lounge_inventory.sql` | **Repaired (Re-runnable)** | Upserts 290 `UAX-AUD-929831` Lounge SKUs conservatively (skips SKUs already loaded via `INVENTORY-PDF:%`, preserves existing stock/price/admin edits). |
| 13 | `supabase/migrations/20261128000014_import_store_inventory.sql` | **Repaired (Re-runnable)** | Upserts 150 `UAX-AUD-957188` Store SKUs conservatively (same non-destructive rules as `13`). |
| 14 | `supabase/migrations/20261129000015_carwash_services.sql` | Re-runnable | Creates & seeds `public.carwash_services`. |
| 15 | `supabase/migrations/20261206000016_complete_inventory_source_import.sql` | One-time Historical Import (Re-runnable with caveat) | **Note:** On production DBs where `16` already ran, **do NOT re-run `16` manually in SQL Editor before `31`** because `16` temporarily runs `DROP INDEX inventory_unit_name_size_uidx` and inserts duplicate PDF rows (if `16` *is* re-run, running `31` immediately afterward re-deduplicates cleanly and rebuilds the partial unique index). |
| 16 | `supabase/migrations/20261206000017_canonical_business_receipt_details.sql` | Idempotent Data Fix | Canonicalizes business receipt phone/paybill values. |
| 17 | `supabase/migrations/20261207000017_carwash_service_types.sql` | Re-runnable Schema | Adds `carwash_services.service_type`. |
| 18 | `supabase/migrations/20261207000018_classify_existing_carpet_services.sql` | Idempotent Data Fix | Classifies explicit carpet wash rows. |
| 19 | `supabase/migrations/20261207000019_primary_admin_staff_approval.sql` | Re-runnable Auth/RLS | Primary super admin & staff approval flow. |
| 20 | `supabase/migrations/20261208000020_allow_requested_super_admin.sql` | Re-runnable | Pending staff request classification. |
| 21 | `supabase/migrations/20261208000021_classify_staff_signup_and_upgrade_existing_clients.sql` | Re-runnable | Staff signup profile classification & audit. |
| 22 | `supabase/migrations/20261208000022_classify_store_auto_accessories.sql` | **Repaired (Re-runnable)** | Adds `department` columns/checks, runs Store vs `AUTO_ACCESSORIES` classification safely (respects SQL Editor `auth.uid() IS NULL` and skips rows restored by `23`), installs triggers. |
| 23 | `supabase/migrations/20261208000023_restore_store_inventory_20261206.sql` | Re-runnable RPC | Installs `restore_store_inventory_20261206()`. |
| 24 | `supabase/migrations/20261208000024_fix_pos_hold_order_department_and_rls.sql` | Re-runnable | Tightens held-bill & inventory department validation and RLS. |
| 25 | `supabase/migrations/20261209000025_fix_vehicle_pos_checkout_rls.sql` | Re-runnable | Car Wash POS vehicle upsert RLS & session scoping. |
| 26 | `supabase/migrations/20261209000026_fix_primary_super_admin_staff_visibility.sql` | Re-runnable | Primary super admin roster visibility. |
| 27 | `supabase/migrations/20261209000027_require_active_staff_identity.sql` | Re-runnable | Requires approved, active staff profile. |
| 28 | `supabase/migrations/20261210000028_restore_paid_carwash_commissions.sql` | **Additive Commission Schema (Re-runnable)** | Adds `carwash_jobs.commission_verified`, `commission_reversed_amount`, `public.carwash_commission_ledger`, server commission triggers. Resolves Error A and Sales History's "Commission ledger unavailable". |
| 29 | `supabase/migrations/20261211000029_preserve_order_item_revisions.sql` | Forward-only (Re-runnable) | Non-destructive `order_items` immutability (`SUPERSEDED` revisions). |
| 30 | `supabase/migrations/20261211000030_repair_staff_access_after_otp_removal.sql` | Forward-only (Re-runnable) | Decouples staff helpers from removed daily OTP functions. |
| 31 | `supabase/migrations/20261211000031_reconcile_inventory_dedup_and_guards.sql` | **New Forward-Only Reconciliation (Re-runnable)** | Runs cleanly on any DB state: updates `protect_inventory_department_changes()` to permit SQL Editor/CLI maintenance, runs idempotent non-destructive dedup into `inventory_dedup_audit`, rebuilds partial `inventory_unit_name_size_uidx`, hardens `log_inventory_price_change()`, and updates `create_paid_carwash_job()` / `protect_carwash_job_commission()` for `profiles.uid OR profiles.id::text`. |

---

## Step 2 — Post-Migration Verification & Historical Audit

1. Execute [`db/verify.sql`](../db/verify.sql) (read-only) and verify:
   - `is_partial_non_archived_index = true` on `inventory_unit_name_size_uidx`
   - `0` rows returned for non-archived duplicate query (#2)
   - `0` rows returned for orphaned order/held-bill reference query (#6)
   - `carwash_jobs.commission_verified` and `carwash_commission_ledger` exist (`#3`, `#7`)
   - All triggers enabled and `anon`/`authenticated` grants match expectations (`#4`, `#8`).
2. Only **after** `db/verify.sql` passes, you may optionally run [`supabase/manual-repairs/carwash_commission_historical_audit.sql`](../supabase/manual-repairs/carwash_commission_historical_audit.sql) (read-only) to review any legacy Car Wash orders missing linked jobs.

---

## Step 3 — Additive Non-Destructive Rollback Notes

> **Zero data deletion:** Never run `DELETE`, `TRUNCATE`, or `DROP TABLE` to roll back migrations `12`–`31`. Use additive reversals only:

- **To unarchive a deduped loser row (`12` / `31`)**: Inspect `public.inventory_dedup_audit` for `(survivor_id, loser_id, loser_stock, survivor_stock_after)`, resolve the name/size difference first so it does not violate `inventory_unit_name_size_uidx`, then `UPDATE public.inventory SET archived = false, is_active = true WHERE id = '<loser_id>';`. Never delete audit rows.
- **To undo SQL Editor maintenance allowance on `protect_inventory_department_changes()` (`22` / `31`)**: Re-apply the stricter function body from `supabase/migrations/20261208000024_fix_pos_hold_order_department_and_rls.sql` (lines 26–61).
- **To roll back `create_paid_carwash_job()` UUID matching (`31`)**: Re-apply `create_paid_carwash_job()` and `protect_carwash_job_commission()` from `supabase/migrations/20261210000028_restore_paid_carwash_commissions.sql`.
