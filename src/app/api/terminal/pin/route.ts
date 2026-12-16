import { NextRequest, NextResponse } from 'next/server';
import * as admin from '@/lib/db/admin';
import { getAdminApp, getDbAdmin } from '@/lib/db/admin';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createPinHash, maskIdentifier, verifyPinHashDetailed } from '@/lib/admin-auth';
import { terminalPinAttemptLimiter } from '@/lib/pin-credentials';
import {
  assertStaffAccessAllowed,
  getStoredPinCredentials,
  resolveStaffIdentity,
  staffIdentityUids,
  type StaffIdentity,
} from '@/lib/staff-identity';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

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

interface AuthenticatedStaff {
  authUid: string;
  identity: StaffIdentity;
  role: string;
  db: admin.firestore.Firestore;
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>;
}

async function authenticatedStaff(request: NextRequest): Promise<AuthenticatedStaff> {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new Error('AUTH_REQUIRED');

  getAdminApp();
  const decoded = await admin.auth().verifyIdToken(token);
  const db = getDbAdmin();
  const supaAdmin = getSupabaseAdminClient();

  // decoded.uid may be the legacy Firebase UID while decoded.sub is always the
  // Supabase UUID. Resolve either form to the same canonical profile.
  const identity =
    (await resolveStaffIdentity(supaAdmin, decoded.uid)) ||
    (await resolveStaffIdentity(supaAdmin, String(decoded.sub || '')));
  if (!identity) throw new Error('STAFF_REQUIRED');

  assertStaffAccessAllowed(identity);
  const role = roleFor(identity, decoded.uid);
  if (!STAFF_ROLES.has(role)) throw new Error('STAFF_REQUIRED');

  return { authUid: decoded.uid, identity, role, db, supaAdmin };
}

function safeProfile(uid: string, profile: Record<string, unknown>, hasPin: boolean) {
  const safe: Record<string, unknown> = { ...profile };
  delete safe.pin;
  delete safe.pinHash;
  delete safe.masterKey;
  delete safe.password;
  return { ...safe, uid, hasPin, pinConfigured: hasPin };
}

/**
 * Writes the canonical credential and synchronizes compatibility records.
 * Returns an error message when any required write fails so callers never
 * report success for a partially persisted PIN.
 */
async function persistPinCredential(
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>,
  identity: StaffIdentity,
  credential: { salt: string; hash: string } | null,
  options: { deviceId?: string; markReset?: boolean; logTag: string; uidLabel: string }
): Promise<string | null> {
  const uids = staffIdentityUids(identity);
  const nowIso = new Date().toISOString();

  if (!credential) {
    const [delRes, devRes, profRes] = await Promise.all([
      supaAdmin.from('staff_pins').delete().eq('uid', identity.supabaseId),
      supaAdmin
        .from('terminal_device_staff')
        .update({ pin_salt: null, pin_hash: null, pin_updated_at: null, pin_reset_at: null })
        .in('uid', uids),
      supaAdmin.from('profiles').update({ has_pin: false, updated_at_ms: Date.now() }).eq('id', identity.supabaseId),
    ]);
    if (delRes.error || devRes.error || profRes.error) {
      console.error(options.logTag, {
        uid: options.uidLabel,
        staffPins: delRes.error?.message || null,
        terminal: devRes.error?.message || null,
        profile: profRes.error?.message || null,
      });
      return 'Could not update the PIN. Please try again.';
    }
    return null;
  }

  const { error: upsertErr } = await supaAdmin.from('staff_pins').upsert(
    {
      uid: identity.supabaseId,
      pin_salt: credential.salt,
      pin_hash: credential.hash,
      updated_at: nowIso,
    },
    { onConflict: 'uid' }
  );
  if (upsertErr) {
    console.error(options.logTag, { uid: options.uidLabel, staffPins: upsertErr.message });
    return 'Could not update the PIN. Please try again.';
  }

  const [devRes, profRes] = await Promise.all([
    supaAdmin
      .from('terminal_device_staff')
      .update({
        pin_salt: credential.salt,
        pin_hash: credential.hash,
        pin_updated_at: nowIso,
        ...(options.markReset ? { pin_reset_at: nowIso } : {}),
      })
      .in('uid', uids),
    supaAdmin.from('profiles').update({ has_pin: true, updated_at_ms: Date.now() }).eq('id', identity.supabaseId),
  ]);
  if (devRes.error || profRes.error) {
    console.error(options.logTag, {
      uid: options.uidLabel,
      terminal: devRes.error?.message || null,
      profile: profRes.error?.message || null,
    });
    return 'PIN was saved, but account sync did not complete. Please try again.';
  }
  return null;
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
      const error = await persistPinCredential(
        supaAdmin,
        actor,
        pin ? createPinHash(pin) : null,
        { logTag: '[TERMINAL_PIN_SET_OWN]', uidLabel }
      );
      if (error) return jsonError(error, 500);
      return NextResponse.json({ success: true, hasPin: Boolean(pin) });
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
      const credentials = await getStoredPinCredentials(supaAdmin, target, { deviceId, db, rawIdentifier: targetUid });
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

      const error = await persistPinCredential(supaAdmin, target, createPinHash(pin), {
        logTag: '[TERMINAL_PIN_SET]',
        uidLabel,
      });
      if (error) return jsonError(error, 500);
      return NextResponse.json({ success: true, hasPin: true });
    }

    if (action === 'verify-pin') {
      const pin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return jsonError('Enter your 4-digit PIN.', 400);

      assertStaffAccessAllowed(target);
      const targetRole = roleFor(target, target.firebaseId);
      if (!STAFF_ROLES.has(targetRole)) {
        return jsonError('This account is not authorized for staff terminal access.', 403);
      }

      const attemptKey = `${target.supabaseId}:${deviceId}`;
      const attempt = terminalPinAttemptLimiter.check(attemptKey);
      if (attempt.blockedUntil > Date.now()) {
        console.warn('[TERMINAL_PIN_THROTTLED]', {
          uid: uidLabel,
          deviceId,
          retryAfterSeconds: Math.ceil(attempt.retryAfterMs / 1000),
        });
        return jsonError('Too many attempts. Try again in 10 minutes.', 429);
      }

      const credentials = await getStoredPinCredentials(supaAdmin, target, {
        deviceId,
        db,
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
        const state = terminalPinAttemptLimiter.recordFailure(attemptKey);
        console.warn('[TERMINAL_PIN_INVALID]', {
          uid: uidLabel,
          deviceId,
          credentialCount: credentials.length,
          sources: credentials.map((credential) => credential.source),
          blocked: state.blockedUntil > 0,
        });
        return jsonError('Incorrect PIN.', 401);
      }

      terminalPinAttemptLimiter.clear(attemptKey);
      console.info('[TERMINAL_PIN_VERIFIED]', {
        uid: uidLabel,
        deviceId,
        source: matched.source,
        pepperId: matched.pepperId,
      });

      // Issue a real Supabase session for the canonical Supabase Auth user.
      // `createCustomToken` encodes a verified {access_token, refresh_token}
      // pair; the browser consumes it through setSession.
      const customToken = await admin.auth().createCustomToken(target.supabaseId, {
        deviceId,
        actorUid: actor.supabaseId,
      });

      await db.collection('audit_logs').add({
        action: 'TERMINAL_PIN_SIGN_IN',
        userId: target.supabaseId,
        actorId: actor.supabaseId,
        details: `${target.displayName} switched onto POS terminal using their 4-digit PIN.`,
        deviceId,
        role: targetRole,
        timestamp: Date.now(),
        severity: 'INFO',
      });

      return NextResponse.json({ customToken });
    }

    return jsonError('Unsupported terminal action.', 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'AUTH_REQUIRED') return jsonError('Sign in is required.', 401);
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
