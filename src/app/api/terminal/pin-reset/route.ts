import { NextRequest, NextResponse } from 'next/server';
import * as admin from '@/lib/db/admin';
import { timingSafeEqual } from 'node:crypto';
import { getDbAdmin } from '@/lib/db/admin';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createPinHash, maskIdentifier } from '@/lib/admin-auth';
import { createOtp, hashOtp } from '@/lib/otp-security';
import { resolveStaffIdentity, staffIdentityUids } from '@/lib/staff-identity';
import { customerNotificationEmail } from '@/lib/email/templates';
import { sendTransactionalEmail } from '@/lib/resend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN']);
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,80}$/;
const SAFE_UID_PATTERN = /^[A-Za-z0-9_.@:+\-]{1,180}$/;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function safeEqualHex(left: string, right: string) {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = String(body?.action || '');
    const targetUid = String(body?.targetUid || '');
    const deviceId = String(body?.deviceId || '');

    if (!SAFE_UID_PATTERN.test(targetUid) || !DEVICE_ID_PATTERN.test(deviceId)) {
      return jsonError('Invalid staff account or terminal.', 400);
    }

    const db = getDbAdmin();
    const supaAdmin = getSupabaseAdminClient();

    const identity = await resolveStaffIdentity(supaAdmin, targetUid);
    if (!identity) return jsonError('Unable to verify this staff account.', 404);
    if (identity.disabled) return jsonError('This staff account has been deactivated.', 403);
    if (!STAFF_ROLES.has(identity.role) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)) {
      return jsonError('This staff account cannot use email PIN recovery.', 403);
    }

    // Requests created before the canonical-ID fix may be keyed by the legacy
    // uid. Accept both so an in-flight recovery is not interrupted.
    const otpIds = Array.from(new Set([identity.supabaseId, targetUid]));
    const uidLabel = maskIdentifier(identity.supabaseId);

    if (action === 'request') {
      const code = createOtp();
      const now = Date.now();
      const otpRef = db.collection('terminal_pin_reset_otps').doc(identity.supabaseId);
      await otpRef.set({
        codeHash: hashOtp(identity.supabaseId, 'terminal-pin-reset', code),
        deviceId,
        createdAt: now,
        lastSentAt: now,
        expiresAt: now + 10 * 60_000,
        attempts: 0,
        consumedAt: null,
      });

      const content = customerNotificationEmail({
        email: identity.email,
        name: identity.displayName,
        subject: 'Your Urban Auto Express staff PIN reset code',
        heading: 'Reset your terminal PIN',
        message: `Your six-digit PIN reset code is ${code}. It expires in 10 minutes. If you did not request this reset, ignore this email.`,
      });
      try {
        await sendTransactionalEmail({ sender: 'auth', to: identity.email, ...content });
      } catch (error) {
        console.error('[TERMINAL_PIN_RESET_EMAIL]', { uid: uidLabel, message: error instanceof Error ? error.message : 'send failed' });
        return jsonError('The reset email could not be sent. Sign in with your password or ask an administrator to update your PIN.', 503);
      }
      return NextResponse.json({
        ok: true,
        expiresInSeconds: 600,
        destination: identity.email.replace(/^(.).+(@.*)$/, '$1••••$2'),
      });
    }

    if (action === 'confirm') {
      const code = String(body?.code || '').trim();
      const pin = String(body?.pin || '').trim();
      if (!/^\d{6}$/.test(code) || !/^\d{4}$/.test(pin)) {
        return jsonError('Enter the six-digit email code and a new four-digit PIN.', 400);
      }

      const now = Date.now();
      let otpId = identity.supabaseId;
      let otpSnap = await db.collection('terminal_pin_reset_otps').doc(otpId).get();
      if (!otpSnap.exists) {
        for (const candidate of otpIds.slice(1)) {
          const legacySnap = await db.collection('terminal_pin_reset_otps').doc(candidate).get();
          if (legacySnap.exists) {
            otpId = candidate;
            otpSnap = legacySnap;
            break;
          }
        }
      }

      const state = await db.runTransaction(async (tx) => {
        const snap = await tx.get(db.collection('terminal_pin_reset_otps').doc(otpId));
        if (!snap.exists) return 'missing' as const;
        const otp = snap.data() || {};
        if (otp.consumedAt) return 'consumed' as const;
        if (Number(otp.expiresAt || 0) <= now) return 'expired' as const;
        const expected = hashOtp(otpId, 'terminal-pin-reset', code);
        if (!safeEqualHex(String(otp.codeHash || ''), expected)) {
          tx.update(db.collection('terminal_pin_reset_otps').doc(otpId), {
            attempts: admin.firestore.FieldValue.increment(1),
            lastAttemptAt: now,
          });
          return 'invalid' as const;
        }
        tx.update(db.collection('terminal_pin_reset_otps').doc(otpId), { consumedAt: now, codeHash: null });
        return 'success' as const;
      });

      if (state === 'success') {
        const { salt, hash } = createPinHash(pin);
        const nowIso = new Date().toISOString();
        const uids = staffIdentityUids(identity, targetUid);

        const { error: upsertErr } = await supaAdmin.from('staff_pins').upsert(
          { uid: identity.supabaseId, pin_salt: salt, pin_hash: hash, updated_at: nowIso },
          { onConflict: 'uid' }
        );
        if (upsertErr) {
          console.error('[TERMINAL_PIN_RESET_UPSERT]', { uid: uidLabel, message: upsertErr.message });
          return jsonError('The reset code was accepted, but the new PIN could not be saved. Please request a new code and try again.', 500);
        }

        const [devRes, profRes] = await Promise.all([
          supaAdmin
            .from('terminal_device_staff')
            .update({ pin_salt: salt, pin_hash: hash, pin_updated_at: nowIso, pin_reset_at: nowIso })
            .in('uid', uids),
          supaAdmin
            .from('profiles')
            .update({ has_pin: true, updated_at_ms: Date.now() })
            .eq('id', identity.supabaseId),
        ]);
        if (devRes.error || profRes.error) {
          console.error('[TERMINAL_PIN_RESET_SYNC]', {
            uid: uidLabel,
            terminal: devRes.error?.message || null,
            profile: profRes.error?.message || null,
          });
          return jsonError('PIN was saved, but account sync did not complete. Please try signing in with the new PIN.', 500);
        }
        return NextResponse.json({ ok: true });
      }
      if (state === 'invalid') return jsonError('The email code is incorrect. Check it and try again.', 400);
      if (state === 'expired') return jsonError('The email code has expired. Request a new one.', 410);
      if (state === 'consumed') return jsonError('This reset code has already been used. Request a new one.', 409);
      return jsonError('The PIN reset request is no longer valid. Request a new code.', 400);
    }

    return jsonError('Unsupported PIN recovery action.', 400);
  } catch (error) {
    console.error('[TERMINAL_PIN_RESET]', {
      category: error instanceof Error ? error.message : 'UNEXPECTED_ERROR',
    });
    return jsonError('PIN recovery could not be completed. Please try again.', 500);
  }
}
