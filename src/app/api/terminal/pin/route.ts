import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDbAdmin } from '@/lib/db/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createPinHash, maskIdentifier, verifyPinHashDetailed } from '@/lib/admin-auth';
import {
  assertStaffAccessAllowed,
  getStoredPinCredentials,
  resolveStaffIdentity,
  type StaffIdentity,
} from '@/lib/staff-identity';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';
import { storePinCredential } from '@/lib/staff-pin-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN']);
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;
const SAFE_UID_PATTERN = /^[A-Za-z0-9_.@:+\-]{1,180}$/;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function roleFor(identity: StaffIdentity, authUid: string): string {
  if (authUid === PRIMARY_SUPER_ADMIN_ID || identity.supabaseId === PRIMARY_SUPER_ADMIN_ID) return 'ADMIN';
  return identity.role;
}

function pinRateKey(scope: string, value: string, secret: string): string {
  return createHmac('sha256', secret).update(`terminal-pin:${scope}:${value}`).digest('hex');
}

function requestIp(request: NextRequest): string {
  return (
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
    'unknown'
  ).slice(0, 80);
}

interface AuthenticatedStaff {
  identity: StaffIdentity;
  role: string;
  db: ReturnType<typeof getDbAdmin>;
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>;
}

async function authenticatedStaff(_request: NextRequest): Promise<AuthenticatedStaff> {
  // Supabase Auth cookies are the only accepted authentication credential.
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('AUTH_REQUIRED');

  const db = getDbAdmin();
  const supaAdmin = getSupabaseAdminClient();
  const identity = await resolveStaffIdentity(supaAdmin, data.user.id);
  if (!identity || identity.supabaseId !== data.user.id) throw new Error('STAFF_REQUIRED');

  assertStaffAccessAllowed(identity);
  const role = roleFor(identity, data.user.id);
  if (!STAFF_ROLES.has(role)) throw new Error('STAFF_REQUIRED');

  return { identity, role, db, supaAdmin };
}

function safeProfile(uid: string, profile: Record<string, unknown>, hasPin: boolean) {
  const safe: Record<string, unknown> = { ...profile };
  delete safe.pin;
  delete safe.pinHash;
  delete safe.masterKey;
  delete safe.password;
  return { ...safe, uid, hasPin, pinConfigured: hasPin };
}



export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const { identity: actor, role: actorRole, db, supaAdmin } = await authenticatedStaff(request);
    const uidLabel = maskIdentifier(actor.supabaseId);

    // Self-service PIN setup/change from /settings (no terminal device required).
    if (action === 'set-own-pin') {
      const pin = String(body?.pin || '').trim();
      if (pin && !/^\d{4}$/.test(pin)) return jsonError('Choose a 4-digit numeric PIN.', 400);
      const result = await storePinCredential(
        supaAdmin,
        actor,
        pin ? createPinHash(pin) : null,
        { logTag: '[TERMINAL_PIN_SET_OWN]', uidLabel }
      );
      if (!result.success) return jsonError(result.error || 'Could not update the PIN.', 500);
      return NextResponse.json({ success: true, hasPin: Boolean(pin), rpcUsed: result.rpcUsed });
    }

    const deviceId = String(body?.deviceId || '');
    const targetUid = String(body?.targetUid || actor.uid);
    if (!DEVICE_ID_PATTERN.test(deviceId) || !SAFE_UID_PATTERN.test(targetUid)) {
      return jsonError('Invalid terminal or staff account.', 400);
    }

    const deviceRef = db.collection('terminal_devices').doc(deviceId);
    const [deviceState, stationState] = await Promise.all([
      deviceRef.get(),
      db.collection('pos_terminals').doc(deviceId).get(),
    ]);

    if (
      actorRole !== 'ADMIN' &&
      ((deviceState.exists && deviceState.data()?.disabled === true) ||
        (stationState.exists && (stationState.data()?.disabled === true || stationState.data()?.locked === true)))
    ) {
      return jsonError('This terminal has been locked or disabled by an administrator.', 423);
    }

    let target = await resolveStaffIdentity(supaAdmin, targetUid);
    if (!target) {
      // Legacy clients may send a Firestore document id rather than a profile field.
      const legacySnap = await db.collection('users').doc(targetUid).get();
      if (legacySnap.exists) {
        const legacy = (legacySnap.data() || {}) as Record<string, unknown>;
        target = await resolveStaffIdentity(
          supaAdmin,
          String(legacy.id || legacy.uid || legacy.email || '')
        );
      }
    }
    if (!target) return jsonError('Unable to resolve this staff account.', 404);

    if (action === 'register') {
      if (actor.supabaseId !== target.supabaseId && actorRole !== 'ADMIN') {
        return jsonError('Staff members must register their own account.', 403);
      }
      assertStaffAccessAllowed(target);

      const { error: deviceErr } = await supaAdmin
        .from('terminal_devices')
        .upsert({ id: deviceId, firebase_id: deviceId, updated_at_ms: Date.now() }, { onConflict: 'id' });
      if (deviceErr) {
        console.error('[TERMINAL_PIN_DEVICE_UPSERT]', { deviceId, message: deviceErr.message });
        return jsonError('Could not prepare this terminal for registration. Please try again.', 500);
      }

      const existingMember = await deviceRef.collection('staff_members').doc(target.supabaseId).get();
      const credentials = await getStoredPinCredentials(supaAdmin, target, { deviceId, rawIdentifier: targetUid });
      const canonicalPin = credentials.find((credential) => credential.source === 'staff_pins');
      const nowIso = new Date().toISOString();

      const { error: memberErr } = await supaAdmin.from('terminal_device_staff').upsert(
        {
          id: `${deviceId}_${target.supabaseId}`,
          firebase_id: `${deviceId}_${target.supabaseId}`,
          device_id: deviceId,
          uid: target.supabaseId,
          display_name: target.displayName,
          email: target.email,
          role: roleFor(target, target.firebaseId) || 'CASHIER',
          photo_url: null,
          ...(canonicalPin
            ? { pin_salt: canonicalPin.salt, pin_hash: canonicalPin.hash }
            : {}),
          registered_at: existingMember.exists ? existingMember.get('registeredAt') || nowIso : nowIso,
          last_seen_at: nowIso,
        },
        { onConflict: 'id' }
      );
      if (memberErr) {
        console.error('[TERMINAL_PIN_REGISTER]', { uid: uidLabel, deviceId, message: memberErr.message });
        return jsonError('Could not register this staff account on the terminal. Please try again.', 500);
      }

      const hasPin = credentials.length > 0;
      return NextResponse.json({ profile: safeProfile(target.uid, { ...target }, hasPin), hasPin });
    }

    if (action === 'set-pin') {
      if (actor.supabaseId !== target.supabaseId && actorRole !== 'ADMIN') {
        return jsonError('Only the account owner or an administrator can set its PIN.', 403);
      }
      assertStaffAccessAllowed(target);
      const pin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return jsonError('Choose a 4-digit numeric PIN.', 400);

      const { error: deviceErr } = await supaAdmin
        .from('terminal_devices')
        .upsert({ id: deviceId, firebase_id: deviceId, updated_at_ms: Date.now() }, { onConflict: 'id' });
      if (deviceErr) {
        console.error('[TERMINAL_PIN_DEVICE_UPSERT]', { deviceId, message: deviceErr.message });
        return jsonError('Could not prepare this terminal for PIN setup. Please try again.', 500);
      }

      const result = await storePinCredential(supaAdmin, target, createPinHash(pin), {
        logTag: '[TERMINAL_PIN_SET]',
        uidLabel,
      });
      if (!result.success) return jsonError(result.error || 'Could not update the PIN.', 500);
      return NextResponse.json({ success: true, hasPin: true, rpcUsed: result.rpcUsed });
    }

    if (action === 'verify-pin') {
      const pin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return jsonError('Enter your 4-digit PIN.', 400);

      assertStaffAccessAllowed(target);
      const targetRole = roleFor(target, target.firebaseId);
      if (!STAFF_ROLES.has(targetRole)) {
        return jsonError('This account is not authorized for staff terminal access.', 403);
      }

      const rateSecret = process.env.STAFF_PIN_RATE_LIMIT_SECRET?.trim() ||
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
      if (!rateSecret) {
        return jsonError('PIN verification is temporarily unavailable. Please sign in with your password.', 503);
      }
      const rateKeys = [
        { key: pinRateKey('identity', target.supabaseId, rateSecret), max: 5 },
        { key: pinRateKey('ip', requestIp(request), rateSecret), max: 20 },
      ];
      for (const bucket of rateKeys) {
        const { data: rateData, error: rateError } = await supaAdmin.rpc('consume_staff_pin_login_attempt', {
          p_attempt_key: bucket.key,
          p_max_attempts: bucket.max,
          p_window_seconds: 600,
        });
        if (rateError) {
          console.error('[TERMINAL_PIN_RATE_LIMIT]', { message: rateError.message });
          return jsonError('PIN verification is temporarily unavailable. Please sign in with your password.', 503);
        }
        const rateResult = Array.isArray(rateData) ? rateData[0] : rateData;
        if (!rateResult || rateResult.allowed !== true) {
          const retryAfter = Math.max(1, Number(rateResult?.retry_after_seconds || 600));
          const response = jsonError('Too many attempts. Try again in 10 minutes.', 429);
          response.headers.set('Retry-After', String(retryAfter));
          return response;
        }
      }

      const credentials = await getStoredPinCredentials(supaAdmin, target, {
        deviceId,
        rawIdentifier: targetUid,
      });
      if (credentials.length === 0) {
        console.warn('[TERMINAL_PIN_MISSING]', { uid: uidLabel, deviceId });
        return jsonError('No PIN is set for this account yet. Sign in with password or ask an admin to set one.', 409);
      }

      let matched: { source: string; pepperId: string | null } | null = null;
      for (const credential of credentials) {
        const result = verifyPinHashDetailed(pin, credential.salt, credential.hash);
        if (result.valid) {
          matched = { source: credential.source, pepperId: result.pepperId };
          break;
        }
      }

      if (!matched) {
        console.warn('[TERMINAL_PIN_INVALID]', {
          uid: uidLabel,
          deviceId,
          credentialCount: credentials.length,
          sources: credentials.map((credential) => credential.source),
        });
        return jsonError('Incorrect PIN.', 401);
      }

      await Promise.all(rateKeys.map(async ({ key }) => {
        const { error } = await supaAdmin.rpc('clear_staff_pin_login_attempt', { p_attempt_key: key });
        if (error) console.warn('[TERMINAL_PIN_RATE_LIMIT_CLEAR]', { message: error.message });
      }));
      console.info('[TERMINAL_PIN_VERIFIED]', {
        uid: uidLabel,
        deviceId,
        source: matched.source,
        pepperId: matched.pepperId,
      });

      // Exchange the verified PIN for a normal Supabase Auth session.
      // The server writes HttpOnly Supabase cookies; no Firebase token is exposed.
      const { data: linkData, error: linkError } = await supaAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: target.email,
      });
      const tokenHash = linkData?.properties?.hashed_token;
      if (linkError || !tokenHash || linkData?.user?.id !== target.supabaseId) {
        console.error('[TERMINAL_PIN_SESSION]', {
          category: 'MAGIC_LINK_GENERATION_FAILED',
          message: linkError?.message || 'Generated Auth identity did not match the staff profile.',
        });
        return jsonError('PIN verified, but a secure Supabase session could not be created. Please sign in with your password.', 503);
      }

      const sessionClient = await createSupabaseServerClient();
      const { data: sessionData, error: sessionError } = await sessionClient.auth.verifyOtp({
        token_hash: tokenHash,
        type: 'magiclink',
      });
      if (sessionError || !sessionData.user || sessionData.user.id !== target.supabaseId || !sessionData.session) {
        await sessionClient.auth.signOut().catch(() => undefined);
        console.error('[TERMINAL_PIN_SESSION]', {
          category: 'SESSION_EXCHANGE_FAILED',
          message: sessionError?.message || 'Session identity did not match the verified staff profile.',
        });
        return jsonError('PIN verified, but a secure Supabase session could not be created. Please sign in with your password.', 503);
      }

      // Audit logging must never invalidate a successfully established session.
      try {
        await db.collection('audit_logs').add({
          action: 'TERMINAL_PIN_SIGN_IN',
          userId: target.supabaseId,
          actorId: actor.supabaseId,
          details: target.displayName + ' switched onto POS terminal using their 4-digit PIN.',
          deviceId,
          role: targetRole,
          timestamp: Date.now(),
          severity: 'INFO',
        });
      } catch (auditError) {
        console.warn('[TERMINAL_PIN_AUDIT]', {
          message: auditError instanceof Error ? auditError.message : 'Audit write unavailable.',
        });
      }

      return NextResponse.json({
        success: true,
        user: { id: target.supabaseId, displayName: target.displayName, role: targetRole },
      });
    }

    return jsonError('Unsupported terminal action.', 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'AUTH_REQUIRED') return jsonError('Sign in is required.', 401);
    if (message === 'STAFF_PROFILE_LOOKUP_UNAVAILABLE') return jsonError('Staff account verification is temporarily unavailable. Please try again shortly; contact an administrator if this continues.', 503);
    if (message === 'ACCOUNT_DISABLED') return jsonError('This staff account has been deactivated.', 403);
    if (message === 'ACCOUNT_PENDING_APPROVAL') {
      return jsonError('This staff account is awaiting approval.', 403);
    }
    if (message === 'ACCOUNT_NOT_APPROVED') return jsonError('This staff account is not approved.', 403);
    if (message === 'STAFF_REQUIRED') return jsonError('A valid staff account is required.', 403);
    console.error('[TERMINAL_ACCESS]', {
      category: message || 'UNEXPECTED_ERROR',
    });
    return jsonError('Terminal authentication could not be completed.', 500);
  }
}
