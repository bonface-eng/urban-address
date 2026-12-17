# Urban Auto Express — Staff PIN Supabase Migration Production Checklist

## Independent logged-out PIN sign-in

| # | Check | Expected result |
|---|-------|-----------------|
| 1 | **Public route** | `/staff/login` is reachable while logged out; `/login` quick-PIN link navigates there. |
| 2 | **Supabase session** | Correct approved staff PIN creates a standard Supabase Auth session through `generateLink` + `verifyOtp`; no Firebase custom token is used for this flow. |
| 3 | **Role destination** | Successful login lands on the workspace resolved from the canonical profile role and assigned units. |
| 4 | **Account restrictions** | Disabled, pending, rejected, and non-staff identities cannot obtain a session. |
| 5 | **Durable throttling** | Apply `20261218000001_staff_pin_login_rate_limit.sql`; verify per-IP, per-identity/IP, and per-identity caps return `429` and `Retry-After`. |
| 6 | **Fail-closed behavior** | Missing limiter RPC or session exchange errors return a safe failure; no session is issued. |
| 7 | **Existing flows** | Email/password, Google sign-in, and authenticated POS account switching continue to work. |

## Pre-deployment verification

| # | Check | Method | Pass |
|---|-------|--------|------|
| 1 | **Backup confirmed** | Supabase dashboard → Recovery point created, or `supabase db dump` saved to secure location. | |
| 2 | **Schema compatible** | Run the preflight check from the migration SQL (section A–B) against the target DB; all columns/constraints exist as expected. | |
| 3 | **No duplicate staff_pins rows** | `SELECT uid, count(*) FROM public.staff_pins GROUP BY uid HAVING count(*) > 1;` must return 0 rows. | |
| 4 | **No invalid uid values** | `SELECT uid FROM public.staff_pins WHERE uid !~ '^[0-9a-f-]{36}$';` must return 0 rows (all uids are valid UUID text). | |
| 5 | **Existing valid PINs test** | Manually verify that at least 3 known staff PINs still work against the current app before any code change. | |
| 6 | **App code at required revision** | Git HEAD must include the PIN source changes from this task (pin-credentials.ts, pin/route.ts, pin-reset/route.ts, staff-identity.ts, admin-auth.ts). | |
| 7 | **TypeScript clean** | `npx tsc --noEmit` passes with zero errors on the changed files. | |
| 8 | **ESLint clean** | `npm run lint` (or equivalent) passes on auth/PIN-related files. | |

## Post-deployment functional checks

| # | Check | Expected result |
|---|-------|-----------------|
| 1 | **Self-service PIN set** | Authenticated staff opens settings → enters existing PIN → enters new 4-digit PIN → submits → receives `{success:true, hasPin:true}`. New PIN works on next verify. |
| 2 | **Self-service PIN change (with existing PIN)** | Staff changes PIN from known value → new PIN verified immediately → old PIN no longer accepted. |
| 3 | **PIN verify (correct)** | Staff enters correct 4-digit PIN → `200` with `customToken` → browser sets session → staff workspace loads with correct profile/role. |
| 4 | **PIN verify (incorrect)** | Staff enters wrong 4-digit PIN → `401 Unauthorized` → attempt counter increments → after 5 failures, `429 Too Many Attempts` for 10 min. |
| 5 | **PIN verify (no credential set)** | Staff account with no PIN set → `409` "No PIN is set for this account yet". |
| 6 | **PIN reset request** | Staff (or admin) triggers reset request → email sent with 6-digit code → code confirmed → new 4-digit PIN accepted → immediate verify works. |
| 7 | **PIN reset (admin)** | Admin triggers reset via server; new PIN propagated to `staff_pins` and `terminal_device_staff`; old PIN invalidated. |
| 8 | **Terminal registration** | Device binds to staff member → `hasPin` reflects canonical `staff_pins` presence. |
| 9 | **Feature-access load** | `/api/admin/feature-access` (admin) returns defaults/overrides without 400. Hook `use-feature-access` loads defaults without 400. |
| 10 | **Navigation telemetry** | `POST /api/telemetry/navigation` returns `200 ok` (or at minimum does not block workspace navigation). |
| 11 | **Telegram heartbeat disabled** | No request to `/api/telegram/presence` (or if present, returns a safe disabled/200 response without blocking). |
| 12 | **No service-role key in browser** | `npm run build` → static output has no `SUPABASE_SERVICE_ROLE_KEY` or `serviceRole` string. |
| 13 | **Staff identity resolution** | `resolveStaffIdentity` maps Supabase UUID, uid, firebase_id, and email correctly to canonical `supabaseId`. |
| 14 | **Approval/role enforcement** | Disabled/pending/unapproved staff cannot verify PIN or access terminal. |
| 15 | **Branch/business-unit restrictions** | Staff only sees terminals/branches they are assigned to. |

## Rollback readiness

| # | Check | Method |
|---|-------|--------|
| 1 | **Rollback file present** | `supabase/manual-migrations/staff_pin_supabase_rollback.sql` exists and is the correct version. |
| 2 | **Rollback tested in isolation** (optional) | Rollback applied to a copy of the DB; all original staff_pins rows preserved; functions/policies dropped. |
| 3 | **App code rollback path** | If RPCs are removed, app falls back to direct service-role writes; confirmed working. |
| 4 | **Data integrity after rollback** | `SELECT count(*) FROM public.staff_pins;` same before and after rollback. |

## Sign-off

| Role | Name | Date | Confirmation |
|------|------|------|--------------|
| Dev Lead | | | All functional checks (1–15) pass. |
| DBA / Supabase Admin | | | Migration executed; backup verified; no data loss. |
| Security Lead | | | No service-role key in browser; RLS policies correct; secrets scan clean. |
| QA Lead | | | All tests pass; manual flows verified. |
| Product Owner | | | Migration approved for production. |
