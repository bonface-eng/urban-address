import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { resolveStaffIdentity, assertStaffAccessAllowed, getStoredPinCredentials } from '@/lib/staff-identity';
import { verifyPinHashDetailed } from '@/lib/admin-auth';
import { getRoleHomeRoute } from '@/lib/role-routing';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';
import { getDbAdmin } from '@/lib/db/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN']);
const IDENTIFIER_PATTERN = /^[A-Za-z0-9_.@:+\-]{1,180}$/;
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;
const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 10 * 60;

function jsonError(message: string, status: number, retryAfter?: number) {
  const response = NextResponse.json({ error: message }, { status });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  if (retryAfter && retryAfter > 0) response.headers.set('Retry-After', String(retryAfter));
  return response;
}

function rateKey(scope: string, value: string, secret: string): string {
  return createHmac('sha256', secret).update(`staff-pin-login:${scope}:${value}`).digest('hex');
}

async function consumeAttempt(
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>,
  key: string,
  maxAttempts = MAX_ATTEMPTS,
  windowSeconds = WINDOW_SECONDS
) {
  const { data, error } = await supaAdmin.rpc('consume_staff_pin_login_attempt', {
    p_attempt_key: key,
    p_max_attempts: maxAttempts,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error('[STAFF_PIN_LOGIN_RATE_LIMIT]', { message: error.message });
    throw new Error('RATE_LIMIT_UNAVAILABLE');
  }
  const result = Array.isArray(data) ? data[0] : data;
  return {
    allowed: result?.allowed === true,
    retryAfter: Math.max(0, Number(result?.retry_after_seconds || 0)),
  };
}

async function clearAttempts(supaAdmin: ReturnType<typeof getSupabaseAdminClient>, keys: string[]) {
  await Promise.all(keys.map(async (key) => {
    const { error } = await supaAdmin.rpc('clear_staff_pin_login_attempt', { p_attempt_key: key });
    if (error) console.warn('[STAFF_PIN_LOGIN_RATE_LIMIT_CLEAR]', { message: error.message });
  }));
}

function clientIp(request: NextRequest): string {
  const real = request.headers.get('x-real-ip')?.trim();
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').pop()?.trim();
  // Prefer the platform-provided real IP; when only a proxy chain exists, use
  // its last hop so a client-supplied leading value cannot evade the IP bucket.
  return (real || forwarded || 'unknown').slice(0, 80);
}

export async function POST(request: NextRequest) {
  let supaAdmin: ReturnType<typeof getSupabaseAdminClient>;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return jsonError('Enter your staff ID and four-digit PIN.', 400);

    const identifier = String(body.identifier || '').trim();
    const pin = String(body.pin || '').trim();
    const deviceId = String(body.deviceId || '').trim();

    if (!IDENTIFIER_PATTERN.test(identifier) || !/^\d{4}$/.test(pin)) {
      return jsonError('Enter your staff ID and four-digit PIN.', 400);
    }
    if (deviceId && !DEVICE_ID_PATTERN.test(deviceId)) {
      return jsonError('This terminal could not be verified. Refresh and try again.', 400);
    }

    const rateSecret = process.env.STAFF_PIN_RATE_LIMIT_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!rateSecret) return jsonError('PIN sign-in is temporarily unavailable. Please use your password.', 503);

    supaAdmin = getSupabaseAdminClient();
    const ip = clientIp(request);
    const normalizedIdentifier = identifier.toLowerCase();
    const lookupIdentifier = identifier.includes('@') ? normalizedIdentifier : identifier;
    const rateChecks = [
      { key: rateKey('ip', ip, rateSecret), maxAttempts: 20, windowSeconds: WINDOW_SECONDS },
      { key: rateKey('identity-ip', `${normalizedIdentifier}|${ip}`, rateSecret), maxAttempts: MAX_ATTEMPTS, windowSeconds: WINDOW_SECONDS },
      { key: rateKey('identity', normalizedIdentifier, rateSecret), maxAttempts: 10, windowSeconds: WINDOW_SECONDS },
    ];
    const keys = rateChecks.map((check) => check.key);

    // Reserve an attempt before doing credential work. The database RPC serializes
    // concurrent requests and applies per-IP, per-identity/IP, and per-identity caps.
    for (const check of rateChecks) {
      const attempt = await consumeAttempt(supaAdmin, check.key, check.maxAttempts, check.windowSeconds);
      if (!attempt.allowed) {
        return jsonError('Too many attempts. Please try again in 10 minutes.', 429, attempt.retryAfter || WINDOW_SECONDS);
      }
    }

    const identity = await resolveStaffIdentity(supaAdmin, lookupIdentifier);
    if (!identity) {
      return jsonError('Staff ID or PIN is incorrect.', 401);
    }

    try {
      assertStaffAccessAllowed(identity);
    } catch {
      return jsonError('Staff ID or PIN is incorrect.', 401);
    }

    const role = identity.supabaseId === PRIMARY_SUPER_ADMIN_ID
      ? 'ADMIN'
      : identity.role.toUpperCase();
    if (!STAFF_ROLES.has(role) || !identity.email || identity.accountType === 'CLIENT') {
      return jsonError('Staff ID or PIN is incorrect, or the account is unavailable.', 401);
    }

    let legacyDb: ReturnType<typeof getDbAdmin> | null = null;
    let credentials = await getStoredPinCredentials(supaAdmin, identity, {
      ...(deviceId ? { deviceId } : {}),
      rawIdentifier: lookupIdentifier,
    });
    // Read the Firestore-era per-terminal credential only as a last-resort
    // compatibility source; canonical Supabase credentials always take priority.
    if (credentials.length === 0 && deviceId) {
      try {
        legacyDb = getDbAdmin();
        credentials = await getStoredPinCredentials(supaAdmin, identity, {
          deviceId,
          db: legacyDb,
          rawIdentifier: lookupIdentifier,
        });
      } catch {
        // A legacy database outage must not expose account or credential details.
      }
    }
    let matched = false;
    for (const credential of credentials) {
      const result = verifyPinHashDetailed(pin, credential.salt, credential.hash);
      matched = result.valid || matched;
    }

    if (!matched) {
      // Do not disclose whether the staff ID exists or has a configured PIN.
      return jsonError('Staff ID or PIN is incorrect.', 401);
    }

    // A successful PIN consumes the attempt budget only until this point. Clear
    // all three per-IP and per-identity buckets after successful verification.
    await clearAttempts(supaAdmin, keys);

    // Generate a one-time Supabase Auth magic-link token server-side, then
    // immediately exchange it in this Route Handler. The browser receives only
    // the normal Supabase session cookies, never an admin key or bearer token.
    const { data: linkData, error: linkError } = await supaAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: identity.email,
    });
    const tokenHash = linkData?.properties?.hashed_token;
    const generatedUserId = linkData?.user?.id;
    if (linkError || !tokenHash || generatedUserId !== identity.supabaseId) {
      console.error('[STAFF_PIN_LOGIN_SESSION]', {
        category: 'MAGIC_LINK_GENERATION_FAILED',
        message: linkError?.message || 'Auth user did not match the canonical staff profile.',
      });
      return jsonError('PIN sign-in could not establish a secure session. Please use your password.', 503);
    }

    const supabase = await createSupabaseServerClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'magiclink',
    });
    if (sessionError || sessionData.user?.id !== identity.supabaseId || !sessionData.session) {
      await supabase.auth.signOut().catch(() => undefined);
      console.error('[STAFF_PIN_LOGIN_SESSION]', {
        category: 'SESSION_EXCHANGE_FAILED',
        message: sessionError?.message || 'Session identity mismatch.',
      });
      return jsonError('PIN sign-in could not establish a secure session. Please use your password.', 503);
    }

    const { data: profile } = await supaAdmin
      .from('profiles')
      .select('role, email, is_super_admin, assigned_units')
      .eq('id', identity.supabaseId)
      .maybeSingle();

    const isSuperAdmin = identity.supabaseId === PRIMARY_SUPER_ADMIN_ID || profile?.is_super_admin === true;
    const redirectTo = getRoleHomeRoute({
      role: profile?.role || role,
      email: identity.email,
      isSuperAdmin,
      assignedUnits: Array.isArray(profile?.assigned_units) ? profile.assigned_units : undefined,
    });

    // Audit is best-effort: a logging outage must not invalidate a correctly
    // established Supabase session.
    try {
      const auditDb = legacyDb || getDbAdmin();
      await auditDb.collection('audit_logs').add({
        action: 'STAFF_PIN_LOGIN',
        userId: identity.supabaseId,
        details: 'Staff signed in using their four-digit PIN.',
        role,
        timestamp: Date.now(),
        severity: 'INFO',
      });
    } catch (auditError) {
      console.warn('[STAFF_PIN_LOGIN_AUDIT]', {
        message: auditError instanceof Error ? auditError.message : 'Audit write unavailable.',
      });
    }

    const response = NextResponse.json({
      success: true,
      redirectTo,
      user: { id: identity.supabaseId, displayName: identity.displayName, role },
    });
    response.headers.set('Cache-Control', 'no-store, max-age=0');
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'RATE_LIMIT_UNAVAILABLE') {
      return jsonError('PIN sign-in is temporarily unavailable. Please use your password.', 503);
    }
    console.error('[STAFF_PIN_LOGIN]', { category: message || 'UNEXPECTED_ERROR' });
    return jsonError('PIN sign-in could not be completed. Please try again.', 500);
  }
}
