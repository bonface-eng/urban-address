# Car Wash commission audit and repair

## Scope and current policy

The paid-order trigger in `supabase/migrations/20261210000028_restore_paid_carwash_commissions.sql` is the financial source of truth. It snapshots each service line, attendant, catalog rate, paid base, and commission in `carwash_commission_ledger`. Rates are percentages from the active Car Wash service or inventory catalog. A ticket discount is allocated proportionally over service subtotal; tax and other ticket extras do not increase the base. Each line is rounded to cents, and earnings post only for a profile whose role is `ATTENDANT`. Missing rates or invalid attendants are flagged for review. Refunds add signed reversal rows; earnings remain unchanged.

No historical policy archive was available in the repository. Current catalog rates are not proof of past rates, so historic rows with no contemporaneous rate evidence remain review items; no production backfill has been applied.

The current order model assigns one attendant to the whole ticket. That attribution is snapshotted onto every service line; multi-attendant splits are not inferred. Vehicle STD/SUV and carpet services use their own active catalog entry. Historical rates and any historic attendant split require documented evidence before write mode can use them.

## Findings and changes

| Severity | Root cause / evidence | Repair |
| --- | --- | --- |
| High | Commission logic existed in more than one client/server path, so checkout and the database could both create earnings. | The payment trigger owns job finalization and ledger creation. Client booking and POS writes no longer provide commission amounts. The ledger unique key makes payment retries idempotent. |
| High | Job totals had no line attribution, immutable rate snapshot, or ledger uniqueness. | Migration 28 adds a per-line ledger with event keys, snapshots, status, and unique constraints. It does not rewrite historic commission amounts. |
| High | Commission writes to `carwash_jobs` were not protected from ordinary client writes. | Migration 28 adds a trigger guard and denies authenticated ledger writes; refund changes create negative ledger entries. |
| High | Historical job commission could be overwritten when a payment callback retried. | Existing nonzero or verified jobs are preserved and flagged for review; only an empty, unverified job can be finalized. |
| High | The order item synchronization function deleted/replaced normalized item rows during edits. | Migrations 02/24/29 now preserve prior line revisions as `SUPERSEDED`; paid, refunded, and cancelled order lines are immutable. Migration 29 replaces cascade deletion with a restrict relationship. |
| Medium | Refund callbacks could repeat or partial refunds could be incremental. | Refund rows use cumulative refund amounts as event keys and post only each newly reached reversal amount. |
| Medium | Sales History did not show per-service attendant earnings or filter totals. | The view reads the ledger, displays service/rate/net/status per ticket, supports attendant filtering and date-filtered attendant totals, and reports ledger loading/error states. |
| Medium | Purging held orders removed transaction history. | Sales History now records cancellation status and an audit event while retaining the order. |
| High | Migrations 26/27 referenced `has_daily_admin_otp()` and `is_full_auth()` after migration 10 dropped those functions with `CASCADE`, which stopped a fresh ordered migration run. | Removed those stale references, retained active-profile and primary-admin checks, and added forward migration 30 so previously tracked installations receive the repair. |

## Worked examples

1. KES 500 exterior at 30% plus KES 500 interior at 10%, paid KES 1,000: bases KES 500 and KES 500; earnings KES 150 + KES 50 = KES 200.
2. Same services with KES 100 discount (paid KES 900): bases KES 450 and KES 450; earnings KES 135 + KES 45 = KES 180.
3. KES 1,000 ticket with KES 200 commission and cumulative refund increasing from KES 500 to KES 750: reversals total KES 150, posted incrementally and without changing the original KES 200 earned rows.

## Historical audit and operations

`supabase/manual-repairs/carwash_commission_historical_audit.sql` is read-only and reports missing/duplicate jobs, unassigned or invalid attendants, unresolved current catalog identity, and commissions on unpaid/refunded orders. Run it in Supabase SQL Editor before considering a historical correction. It reports duplicates; it does not delete them. `scripts/reconcile-carwash-commissions.mjs` exports a line-level CSV and Markdown report by default. It will only add adjustment rows when explicitly supplied with reviewed historical rate evidence and the confirmation environment variable. It never changes or deletes old rows.

Run from the repository root after setting `DATABASE_URL` to a Supabase Postgres connection in your private shell (the script does not read or print `.env` files):

```powershell
node scripts/reconcile-carwash-commissions.mjs
```

Supply reviewed evidence as a private JSON file, one record per ticket and product (the evidence note should identify the dated policy source):

```json
[{"ticket_id":"ticket-id","product_id":"service-id","rate":30,"evidence":"approved rate sheet 2026-01-01","approved_by":"reviewer name"}]
```

After reviewing the generated CSV and Markdown report, additive apply requires both explicit flags:

```powershell
$env:CARWASH_COMMISSION_APPLY_CONFIRM = 'APPLY_REVIEWED_CARWASH_ADJUSTMENTS'
node scripts/reconcile-carwash-commissions.mjs --apply --rates-file C:\private\reviewed-rates.json
```

Rollback appends equal and opposite reversal rows for those adjustments; rerunning it is idempotent:

```powershell
node scripts/reconcile-carwash-commissions.mjs --rollback --rates-file C:\private\reviewed-rates.json
```

Use a read-only/reporting account for dry run. Keep the rates file and generated reports outside the repository; reconcile the totals per attendant against the ledger before any write-mode run.

## Verification

All 30 migration files were applied in order in an isolated PostgreSQL-compatible fixture with Supabase auth/storage stubs and the repo's expected bootstrap users. PGlite does not bundle `pgcrypto` or `uuid-ossp`, so those two extension declaration statements were omitted in the fixture; UUID generation used the PostgreSQL built-in. The changed commission migrations were also exercised with representative `orders`, `carwash_jobs`, catalog, profile, audit, and normalized line tables: KES 200 two-line calculation, cumulative KES 150 refund reversal, commission write protection, paid/refunded line immutability, delete restriction, and append-only line revisions. This validates migration SQL against the local engine and Supabase-shaped dependencies; it is not a connection to the hosted Supabase project.

The existing repository lint command reports substantial pre-existing violations across `src` (baseline 1,330 findings, including 633 errors). In this run, the full Vitest suite reported 184 passing tests, 6 skipped, and the same unrelated employee approval test failure (`src/app/employees/page.test.tsx:78`, missing `Jane Applicant`). Focused Sales History tests (2) and commission calculator tests (3) passed. Typecheck passed; the production build was rerun after these changes. No production Supabase migration was executed.
