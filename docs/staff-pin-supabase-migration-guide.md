# Urban Auto Express — Staff PIN Supabase Source-of-Truth Migration Guide

## Overview
This guide documents the manual SQL migration, verification steps, and rollback procedure for making Supabase the single authoritative source of staff PIN credentials. Supabase Auth provides identities and sessions; Supabase PostgreSQL stores the canonical PIN credential records.

**Do not execute this SQL against production until you have:**
- Verified a recent backup or recovery point exists.
- Confirmed the app code changes (pin-credentials.ts, pin/route.ts, pin-reset/route.ts, staff-identity.ts, admin-auth.ts) are deployed to the running instance.
- Read and approved the rollback procedure.

---

## Preconditions (must pass before running migration)

| # | Check | Status |
|---|-------|--------|
| 1 | `git status` is clean or only contains intended app/SQL changes. | |
| 2 | `npx tsc --noEmit` passes with no new errors. | |
| 3 | Baseline Vitest run: all previously passing tests still pass (note: some failures may be pre-existing, e.g. `cloudflare.test.ts`, `terminal-journey.test.ts` stale Telegram assertions). | |
| 4 | A Supabase project backup or recovery point has been created via the Supabase dashboard or `supabase db dump`. | |
| 5 | The `supabase/migrations/` directory migration order has been respected; this manual migration is applied **after** all migrations in `supabase/migrations/` that create `staff_pins`, `profiles`, etc. | |
| 6 | No staff member has been forced to reset their PIN during this window; all existing valid PINs must continue working. | |

---

## Step-by-step execution

### Step 1 — Open the Supabase SQL Editor
1. Go to https://supabase.project/your-project/reflexdb/sql/new (replace with your project).
2. Ensure you are connected to the correct production (or staging) database.

### Step 2 — Paste and run the forward migration
1. Open `supabase/manual-migrations/staff_pin_supabase_source_of_truth.sql`.
2. Paste the entire file contents into the SQL Editor.
3. Click **Run** (or `Cmd/Ctrl + Enter`).
4. **Note:** Supabase SQL Editor runs each statement in its own implicit transaction. If any statement errors, the rest continue (best-effort). The file is designed with `IF NOT EXISTS`, `DO $$` guards, and `CREATE ... IF NOT EXISTS` so re-runs are safe.

### Step 3 — Verify the migration succeeded
Run the **verification queries** (Section F of the SQL file) immediately after Step 2. All checks must pass. If any check fails, consult the error, do not proceed with app deployment until resolved.

### Step 4 — Confirm app behaviour
1. Restart the Next.js development server (or redeploy) so the new RPCs and policies take effect.
2. Test the following flows manually (or via existing tests):
   - **Self-service PIN set/change** via `/api/terminal/pin` with action `set-own-pin`.
   - **PIN verify** via `/api/terminal/pin` with action `verify-pin` using a known correct PIN.
   - **PIN reset request/confirm** via `/api/terminal/pin-reset`.
   - **Terminal registration** via `/api/terminal/pin` with action `register`.
3. Confirm that **old valid PINs still work** (the compatibility guard in `terminal_device_staff` ensures this).
4. Confirm that **new PINs invalidate old ones** after a successful self-service change.

### Step 5 — Run the verification queries from the SQL file
See Section F of `staff_pin_supabase_source_of_truth.sql`. All of these should return the expected results:

- Tables `staff_pins`, `staff_pin_attempts` (if created) exist with correct columns.
- Functions `set_staff_pin_credential()`, `staff_pin_credential_metadata()` exist.
- RLS is enabled on `staff_pins`.
- Policies `guard_staff_pins_no_revival` and `staff_pin_attempts_self_policy` exist.
- No plaintext PIN values appear in any query output.

---

## Rollback procedure

If you need to undo the metadata changes added by the forward migration:

### Step 1 — Open the Supabase SQL Editor
Same as Step 1 above.

### Step 2 — Paste and run the rollback file
1. Open `supabase/manual-migrations/staff_pin_supabase_rollback.sql`.
2. Paste the entire file contents.
3. Click **Run**.

### Step 3 — Verify rollback
Run the same verification queries from the forward migration; the dropped objects should no longer exist. The `staff_pins` table rows and their `pin_salt`/`pin_hash` values are **preserved** — only the new columns, functions, and policies are removed.

### Step 4 — Redeploy app code
If you rolled back the SQL functions/policies, you must also redeploy the app code to the version that does not call the now-removed RPCs. The app will fall back to the direct service-role writes that existed before this migration.

### Step 5 — Confirm no data loss
Verify that all existing staff PIN salt/hash values remain intact in `staff_pins` and `terminal_device_staff`. A quick check:

```sql
SELECT uid, algorithm, credential_version, has_pin FROM public.staff_pins LIMIT 5;
```

All rows must be present with their original data.

---

## Post-deployment checklist

| # | Check | Pass? |
|---|-------|-------|
| 1 | `npx tsc --noEmit` clean (no new type errors). | |
| 2 | `npm run build` succeeds (72 static pages, no new errors). | |
| 3 | `git diff --check` — no whitespace errors in any modified files. | |
| 4 | All previously passing tests still pass (re-run `npx vitest run`). | |
| 5 | Self-service PIN set works: authenticate staff → set new 4-digit PIN → verify new PIN works on next verify request. | |
| 6 | Existing valid PINs still work after the migration (compatibility rows in `terminal_device_staff` are intact). | |
| 7 | PIN verify rejects incorrect PINs with `401 Unauthorized`. | |
| 8 | PIN reset request sends email and confirms with new PIN. | |
| 9 | Terminal registration binds operator to device and shows correct `hasPin`. | |
| 10 | Feature-access `/api/admin/feature-access` loads without 400 errors. | |
| 11 | Navigation telemetry `POST /api/telemetry/navigation` returns `200` (or at minimum `500` no longer blocks the page). | |
| 12 | Telegram presence heartbeat no longer fires (or returns a safe disabled response). | |
| 13 | No service-role key exposed in browser bundles (check with `npm run build && grep -R "serviceRole\|SUPABASE_SERVICE_ROLE" out/`). | |
| 14 | Admin can change feature access via `/api/admin/feature-access` without 400 Bad Request. | |
| 15 | Staff identity resolution (`resolveStaffIdentity`) correctly maps all identifier forms (Supabase UUID, uid, firebase_id, email) to canonical `supabaseId`. | |
| 16 | No `404 Not Found` for `/api/telegram/presence` — Telegram heartbeat is disabled/optional. | |
| 17 | `supabase_pin_credential_metadata()` RPC returns `has_credential` boolean but omits `salt` and `hash`. | |
| 18 | `set_staff_pin_credential()` RPC is restricted to the account owner (via `auth.uid()`) or `service_role`. | |

---

## Remaining manual configuration (after migration)

| Item | Action | Owner | Due |
|------|--------|-------|-----|
| Verify `STAFF_PIN_PEPPER` env var is set (or falls back to builtin). | Check `.env.local` / deployment env. | DevOps | |
| Ensure `SUPABASE_SERVICE_ROLE_KEY` is available to the server (not leaked to browser). | Audit `next.config.mjs`/env. | DevOps | |
| If using the `set_staff_pin_credential()` RPC from the browser, ensure every client-facing PIN change goes through a server endpoint that validates `auth.uid()` before calling the RPC. | Code review. | Backend lead | |
| Confirm the `staff_pin_attempts` table is populated if you have multiple server instances (durable throttle). | Monitoring. | SRE | |
| Update any documentation that references the old PIN storage locations. | Docs team. | Technical writer | |
| Run the production verification checklist (Section 9 of this guide). | QA. | QA lead | |

---

## Revision history

| Date | Version | Description |
|------|---------|-------------|
| 2026-12-16 | 1.0.0 | Initial release. Supersedes all prior PIN auth architecture drafts. |
