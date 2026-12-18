# POS terminal PIN authentication and settings recovery

## Scope

The existing POS terminal lock screen in `src/components/pos/terminal-lock.tsx` is retained. Its operator selection, four-digit keypad, forgot-PIN email recovery, password fallback, branding, responsive layout, and workspace return controls are not replaced or redesigned.

## Root cause

The browser auth compatibility layer in `src/lib/db/auth-client.ts` adapts Supabase Auth users and exposes `getIdToken()` as a compatibility name for the Supabase access token. The terminal PIN API previously passed that token to Firebase Admin `verifyIdToken()`. A Supabase JWT is not a Firebase ID token, so the endpoint returned HTTP 500 while trying to authenticate a valid Supabase session.

The same mismatch existed in the settings PIN-save request: it sent the adapted Supabase access token as a Bearer token to the Firebase-token verifier.

## Changes in this branch

- `POST /api/terminal/pin` now authenticates the caller using `createSupabaseServerClient().auth.getUser()` and resolves the canonical `profiles.id` UUID. It no longer accepts Firebase ID tokens as an authentication mechanism.
- POS terminal registration and PIN settings requests use the same-origin Supabase session cookies.
- A successful terminal PIN check exchanges a one-time Supabase Auth magic-link token on the server and writes the normal HttpOnly Supabase session cookies. No Firebase custom token or service-role credential is returned to the browser.
- POS account switching refreshes the shared Supabase auth observer and reloads the active staff profile from the canonical Supabase-backed profile data.
- PIN creation and clearing use the existing service-role-only `set_staff_pin_credential(text,text,text,text,integer,text)` and `clear_staff_pin_credential(text)` RPCs. Direct-table fallback writes have been removed so an RPC permission/schema failure cannot be silently hidden by a different write path.
- Clearing a PIN first clears known Supabase terminal compatibility copies; if that cleanup fails, the canonical PIN remains intact.
- PIN attempts use durable service-role-only Supabase rate-limit RPCs keyed by canonical staff UUID and request IP, so attempts are enforced across serverless instances and cannot be bypassed by changing legacy identifiers or terminal IDs.
- API and persistence tests cover Supabase identity verification, one-time session exchange, durable rate-limit failures, canonical PIN write failures, stale compatibility credentials, and safe PIN clearing.

## Production database verification

The connected Supabase project was inspected read-only before changing application code:
- `staff_pins` contains the canonical salted/peppered PIN hashes.
- `profiles.has_pin` exists.
- Both canonical set/clear RPCs exist and are executable by `service_role`; they are not executable by `anon` or `authenticated`.
- The staff account shown in the supplied settings screenshot resolves to an active, approved `STAFF` profile and matching Supabase Auth user.
- The durable PIN login attempt table and its two service-role-only RPCs already exist.

A transaction-level verification invoked both PIN set and clear RPCs against that account, then rolled back the transaction. The post-rollback check confirmed the account still had zero PIN rows and `has_pin=false`; no credential or account state was changed by the verification.

## Validation required before merge

Run CI on this branch and require:
- `src/app/api/terminal/pin/route.test.ts`
- `src/lib/staff-pin-store.test.ts`
- `src/components/pos/terminal-journey.test.ts`
- full Vitest suite
- typecheck
- lint
- production build
- Vercel preview deployment

Manual preview checks:
1. Existing signed-in staff member opens the terminal lock and can register the device without a Firebase Bearer token.
2. Correct PIN switches to the selected staff member's Supabase Auth identity and unlocks the POS.
3. Incorrect PIN does not issue a session.
4. PIN save and clear from Profile & Settings succeed for an active approved staff profile.
5. PIN reset by email still works and writes through the canonical Supabase PIN RPC.
6. Password sign-in, Google OAuth, role-based redirects, and all three POS workspaces continue to work.

Do not merge if any of these checks fail. No production PIN was set, cleared, or changed during this remediation.
