# Independent staff PIN authentication

## Authentication flow

1. The public `/staff/login` page accepts a staff email/identifier and a four-digit PIN. It never resolves staff identities in the browser.
2. `POST /api/auth/pin` resolves the identifier to the canonical `profiles.id` using the server-only Supabase admin client.
3. The server checks that the profile is an enabled, approved staff account and verifies the existing salted/peppered scrypt PIN hash. PIN hashes, salts, service-role credentials, and tokens are never returned to the browser.
4. A one-time Supabase Auth magic-link token is generated server-side and immediately exchanged with `auth.verifyOtp({ type: 'magiclink' })` through the cookie-aware Supabase server client. The response sets the standard Supabase session cookies.
5. The browser refreshes its Supabase auth observer and navigates to the server-selected role workspace.

The existing authenticated POS account-switch flow at `/api/terminal/pin` remains separate and is not weakened to permit anonymous requests.

## Abuse protection

The API calls the service-role-only `consume_staff_pin_login_attempt` RPC before looking up an identity or reading a PIN credential. The database serializes updates per opaque HMAC key, so concurrent guesses cannot race the limit.

- Per IP: 20 attempts per 10 minutes.
- Per identifier + IP: 5 attempts per 10 minutes.
- Per identifier across IPs: 10 attempts per 10 minutes.
- Successful authentication clears all three buckets.
- Unknown, disabled, unapproved, and incorrect-credential responses do not reveal whether an identity exists.
- If the limiter RPC is unavailable, PIN login fails closed with HTTP 503.

The HMAC key is derived from `STAFF_PIN_RATE_LIMIT_SECRET`. If that optional server-only variable is unset, the server-only `SUPABASE_SERVICE_ROLE_KEY` is used. If configuring a dedicated key, use a random secret of at least 32 bytes and keep it identical across all application instances.

## Database deployment

Apply migration:

`supabase/migrations/20261218000001_staff_pin_login_rate_limit.sql`

The migration creates only the opaque rate-limit table and two service-role-only RPCs. It does not modify profiles, PIN credentials, auth users, sales, inventory, or other business data. RLS is enabled and direct table/function access is revoked from `anon` and `authenticated`.

Do not deploy the new application route until this migration is applied to the target Supabase project. The API intentionally fails closed if the RPC is missing.

## Verification

Run:

- `npx vitest run src/app/api/auth/pin/route.test.ts src/app/staff/login/page.test.tsx src/app/login/page.test.tsx`
- `npm run typecheck`
- `npm run lint`
- `npm run build`

Manual production checks:
- A logged-out approved staff member can sign in with a valid identifier and PIN.
- The browser receives standard Supabase session cookies and middleware recognizes the session on the next request.
- Staff with disabled, pending, rejected, or non-staff profiles cannot obtain a session.
- Incorrect PINs do not create a session and repeated attempts return HTTP 429 with `Retry-After`.
- Existing email/password, Google login, and authenticated POS account switching continue to work.
