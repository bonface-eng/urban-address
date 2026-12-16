import { NextRequest, NextResponse } from 'next/server';
import * as admin from '@/lib/db/admin';
import { getAdminApp, getDbAdmin } from '@/lib/db/admin';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createPinHash, verifyPinHash } from '@/lib/admin-auth';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';


export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN']);
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function authenticatedStaff(request: NextRequest) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new Error('AUTH_REQUIRED');

  getAdminApp();
  const decoded = await admin.auth().verifyIdToken(token);
  const email = String(decoded.email || '').trim().toLowerCase();
  const db = getDbAdmin();
  const supaAdmin = getSupabaseAdminClient();

  // Resolve profile robustly across uid/id shapes (legacy firebase uid vs Supabase UUID).
  let profileSnap = await db.collection('users').doc(decoded.uid).get();
  let profile = profileSnap.data() || {};
  let profileId = String((profile as any).id || '');
  if (!profileSnap.exists) {
    const byId = await supaAdmin.from('profiles').select('*').or(`id.eq.${decoded.uid},uid.eq.${decoded.uid},firebase_id.eq.${decoded.uid}`).maybeSingle();
    if (byId.data) {
      profile = byId.data as any;
      profileId = String((byId.data as any).id || '');
      profileSnap = { exists: true, data: () => profile, get: (k: string) => (profile as any)?.[k] } as any;
    }
  } else {
    profileId = String((profile as any).id || profileId || '');
  }
  if (profile.disabled === true) throw new Error('ACCOUNT_DISABLED');

  const approval = String((profile as any).approvalStatus || (profile as any).approval_status || 'legacy').toLowerCase();
  const status = String((profile as any).status || '');
  if ((status && status !== 'active') || profile.disabled === true) throw new Error('ACCOUNT_DISABLED');
  const accountType = String((profile as any).accountType || (profile as any).account_type || '').toUpperCase();
  if (accountType === 'STAFF' && !['approved', 'legacy'].includes(approval)) throw new Error('ACCOUNT_NOT_APPROVED');
  const role = (decoded.uid === PRIMARY_SUPER_ADMIN_ID || profileId === PRIMARY_SUPER_ADMIN_ID) ? 'ADMIN' : String((profile as any).role || '').toUpperCase();
  if (!STAFF_ROLES.has(role)) throw new Error('STAFF_REQUIRED');

  const canonicalUid = String((profile as any).uid || decoded.uid);
  return { uid: canonicalUid, authUid: decoded.uid, profileId, email, role, profile, db, supaAdmin };
}

function safeProfile(uid: string, profile: Record<string, any>, hasPin: boolean) {
  const { pin: _pin, pinHash: _pinHash, masterKey: _masterKey, password: _password, ...safe } = profile;
  return { ...safe, uid, hasPin, pinConfigured: hasPin };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const { uid: actorUid, authUid, profileId, role: actorRole, profile: actorProfile, db, supaAdmin } = await authenticatedStaff(request);
    const actorProfileUuid = profileId || authUid;

    // Profile self-service optional PIN setup/change (from /settings without needing a terminal deviceId)
    if (action === 'set-own-pin') {
      const pin = String(body?.pin || '').trim();
      if (pin === '') {
        const [delRes, devRes, profRes] = await Promise.all([
          supaAdmin.from('staff_pins').delete().eq('uid', actorUid),
          supaAdmin.from('terminal_device_staff').update({ pin_salt: null, pin_hash: null, pin_updated_at: null }).eq('uid', actorUid),
          supaAdmin.from('profiles').update({ has_pin: false, updated_at_ms: Date.now() }).eq('id', actorProfileUuid),
        ]);
        if (delRes.error || devRes.error || profRes.error) {
          console.error('[TERMINAL_PIN_CLEAR]', { uid: actorUid, del: delRes.error?.message, dev: devRes.error?.message, profile: profRes.error?.message });
          return jsonError('Could not clear your PIN. Please try again.', 500);
        }
        return NextResponse.json({ success: true, hasPin: false });
      }
      if (!/^\d{4}$/.test(pin)) {
        return jsonError('Choose a 4-digit numeric PIN.', 400);
      }
      const { salt, hash } = createPinHash(pin);
      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await supaAdmin.from('staff_pins').upsert(
        { uid: actorUid, pin_salt: salt, pin_hash: hash, updated_at: nowIso },
        { onConflict: 'uid' }
      );
      if (upsertErr) {
        console.error('[TERMINAL_PIN_SET_OWN_UPSERT]', { uid: actorUid, message: upsertErr.message });
        return jsonError('Could not update your PIN. Please try again.', 500);
      }
      const [devRes, profRes] = await Promise.all([
        supaAdmin.from('terminal_device_staff').update({ pin_salt: salt, pin_hash: hash, pin_updated_at: nowIso }).eq('uid', actorUid),
        supaAdmin.from('profiles').update({ has_pin: true, updated_at_ms: Date.now() }).eq('id', actorProfileUuid),
      ]);
      if (devRes.error || profRes.error) {
        console.error('[TERMINAL_PIN_SET_OWN_SYNC]', { uid: actorUid, dev: devRes.error?.message, profile: profRes.error?.message });
        return jsonError('PIN was saved, but account sync did not complete. Please try again.', 500);
      }
      return NextResponse.json({ success: true, hasPin: true });
    }

    const deviceId = String(body?.deviceId || '');
    const targetUid = String(body?.targetUid || actorUid);
    if (!DEVICE_ID_PATTERN.test(deviceId) || !targetUid || targetUid.length > 128) {
      return jsonError('Invalid terminal or staff account.', 400);
    }

    const deviceRef = db.collection('terminal_devices').doc(deviceId);
    const memberRef = deviceRef.collection('staff_members').doc(targetUid);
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

    if (action === 'register') {
      if (actorUid !== targetUid && actorRole !== 'ADMIN') {
        return jsonError('Staff members must register their own account.', 403);
      }
      const userSnap = await db.collection('users').doc(targetUid).get();
      const profile = userSnap.exists ? userSnap.data() || {} : actorProfile;
      if (profile.disabled === true) return jsonError('This staff account has been deactivated.', 403);

      // Ensure parent terminal_devices row exists to satisfy foreign key on terminal_device_staff
      await supaAdmin
        .from('terminal_devices')
        .upsert({ id: deviceId, firebase_id: deviceId, updated_at_ms: Date.now() }, { onConflict: 'id' });

      const [{ data: globalPin }, existingMember] = await Promise.all([
        supaAdmin.from('staff_pins').select('pin_salt, pin_hash').eq('uid', targetUid).maybeSingle(),
        memberRef.get(),
      ]);

      const nowIso = new Date().toISOString();
      await supaAdmin.from('terminal_device_staff').upsert(
        {
          id: `${deviceId}_${targetUid}`,
          firebase_id: `${deviceId}_${targetUid}`,
          device_id: deviceId,
          uid: targetUid,
          display_name: String(profile.displayName || 'Staff member').slice(0, 120),
          email: String(profile.email || '').slice(0, 254),
          role: String(profile.role || actorRole || 'CASHIER').toUpperCase(),
          photo_url: typeof profile.photoURL === 'string' ? profile.photoURL.slice(0, 1000) : null,
          ...(globalPin?.pin_hash && globalPin?.pin_salt
            ? { pin_salt: globalPin.pin_salt, pin_hash: globalPin.pin_hash }
            : {}),
          registered_at: existingMember.exists ? existingMember.get('registeredAt') || nowIso : nowIso,
          last_seen_at: nowIso,
        },
        { onConflict: 'id' }
      );

      const hasPin = Boolean(globalPin?.pin_hash || existingMember.get('pinHash') || profile.hasPin);
      return NextResponse.json({
        profile: safeProfile(targetUid, profile, hasPin),
        hasPin,
      });
    }

    if (action === 'set-pin') {
      if (actorUid !== targetUid && actorRole !== 'ADMIN') {
        return jsonError('Only the account owner or an administrator can set its PIN.', 403);
      }
      const pin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return jsonError('Choose a 4-digit numeric PIN.', 400);

      const { data: targetProfileRow } = await supaAdmin
        .from('profiles')
        .select('id, uid, firebase_id')
        .or(`id.eq.${targetUid},uid.eq.${targetUid},firebase_id.eq.${targetUid}`)
        .maybeSingle();
      const targetProfileUuid = String((targetProfileRow as any)?.id || targetUid);
      const targetCanonicalUid = String((targetProfileRow as any)?.uid || targetUid);

      const { salt, hash } = createPinHash(pin);
      const nowIso = new Date().toISOString();

      const { error: deviceErr } = await supaAdmin
        .from('terminal_devices')
        .upsert({ id: deviceId, firebase_id: deviceId, updated_at_ms: Date.now() }, { onConflict: 'id' });
      if (deviceErr) {
        console.error('[TERMINAL_PIN_DEVICE_UPSERT]', { deviceId, message: deviceErr.message });
        return jsonError('Could not prepare this terminal for PIN setup. Please try again.', 500);
      }

      const { error: upsertErr } = await supaAdmin.from('staff_pins').upsert(
        { uid: targetCanonicalUid, pin_salt: salt, pin_hash: hash, updated_at: nowIso },
        { onConflict: 'uid' }
      );
      if (upsertErr) {
        console.error('[TERMINAL_PIN_SET_UPSERT]', { targetUid: targetCanonicalUid, message: upsertErr.message });
        return jsonError('Could not update the PIN. Please try again.', 500);
      }

      const [devRes, profRes] = await Promise.all([
        supaAdmin
          .from('terminal_device_staff')
          .update({ pin_salt: salt, pin_hash: hash, pin_updated_at: nowIso })
          .or(`uid.eq.${targetCanonicalUid},uid.eq.${targetUid}`),
        supaAdmin.from('profiles').update({ has_pin: true, updated_at_ms: Date.now() }).eq('id', targetProfileUuid),
      ]);
      if (devRes.error || profRes.error) {
        console.error('[TERMINAL_PIN_SET_SYNC]', { targetUid: targetCanonicalUid, dev: devRes.error?.message, profile: profRes.error?.message });
        return jsonError('PIN was saved, but account sync did not complete. Please try again.', 500);
      }

      return NextResponse.json({ success: true, hasPin: true });
    }

    if (action === 'verify-pin') {
      const pin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) return jsonError('Enter your 4-digit PIN.', 400);

      const targetProfileSnap = await db.collection('users').doc(targetUid).get();
      const targetProfile = targetProfileSnap.data() || {};
      if (!targetProfileSnap.exists || targetProfile.disabled === true) {
        return jsonError('This account is not active for staff access.', 403);
      }
      const targetRole = String(targetProfile.role || '').toUpperCase();
      if (!STAFF_ROLES.has(targetRole)) {
        return jsonError('This account is not authorized for staff terminal access.', 403);
      }

      // Resolve all legacy/current identifiers to tolerate uid-shape drift (firebase uid vs Supabase UUID vs profile uid).
      const candidateUids = Array.from(new Set([
        targetUid,
        String(targetProfile.uid || ''),
        String(targetProfile.id || ''),
        String((targetProfile as any).firebase_id || ''),
      ].filter(Boolean)));

      let globalPin: { pin_salt?: string | null; pin_hash?: string | null } | null = null;
      for (const uidCandidate of candidateUids) {
        const { data, error } = await supaAdmin.from('staff_pins').select('pin_salt, pin_hash').eq('uid', uidCandidate).maybeSingle();
        if (error) {
          console.error('[TERMINAL_PIN_LOOKUP]', { targetUid, uidCandidate, message: error.message });
          continue;
        }
        if (data?.pin_hash && data?.pin_salt) {
          globalPin = data;
          break;
        }
      }

      // Terminal-device record may have been stored under a different uid form.
      let memberSnap = await memberRef.get();
      if ((!memberSnap.exists || !memberSnap.get('pinHash')) && candidateUids.length > 0) {
        for (const uidCandidate of candidateUids) {
          if (uidCandidate === targetUid) continue;
          const altRef = deviceRef.collection('staff_members').doc(uidCandidate);
          const altSnap = await altRef.get();
          if (altSnap.exists && altSnap.get('pinHash')) {
            memberSnap = altSnap;
            break;
          }
        }
      }

      const salt = String(globalPin?.pin_salt || memberSnap.get('pinSalt') || '');
      const expectedHash = String(globalPin?.pin_hash || memberSnap.get('pinHash') || '');
      if (!salt || !expectedHash) {
        console.warn('[TERMINAL_PIN_MISSING]', { targetUid, candidateCount: candidateUids.length });
        return jsonError('No PIN is set for this account yet. Sign in with password or ask an admin to set one.', 409);
      }

      if (!verifyPinHash(pin, salt, expectedHash)) {
        console.warn('[TERMINAL_PIN_INVALID]', { targetUid, hasGlobal: Boolean(globalPin?.pin_hash), hasDevice: Boolean(memberSnap.get('pinHash')) });
        return jsonError('Incorrect PIN.', 401);
      }

      const customToken = await admin.auth().createCustomToken(targetUid, {
        deviceId,
        actorUid,
      });

      const staffName = String(targetProfile.displayName || targetProfile.email || targetUid).slice(0, 120);
      const signedInAt = Date.now();
      await db.collection('audit_logs').add({
        action: 'TERMINAL_PIN_SIGN_IN',
        userId: targetUid,
        actorId: actorUid,
        details: `${staffName} switched onto POS terminal using their 4-digit PIN.`,
        deviceId,
        role: targetRole,
        timestamp: signedInAt,
        severity: 'INFO',
      });

      const terminalName = String(
        deviceState.data()?.name || deviceState.data()?.terminalName || deviceState.data()?.label || deviceId
      ).slice(0, 80);


      return NextResponse.json({ customToken });
    }

    return jsonError('Unsupported terminal action.', 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'AUTH_REQUIRED') return jsonError('Sign in is required.', 401);
    if (message === 'ACCOUNT_DISABLED') return jsonError('This staff account has been deactivated.', 403);
    if (message === 'STAFF_REQUIRED') return jsonError('A valid staff account is required.', 403);
    console.error('[TERMINAL_ACCESS]', error);
    return jsonError('Terminal authentication could not be completed.', 500);
  }
}
