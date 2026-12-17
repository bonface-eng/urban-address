/**
 * src/lib/staff-pin-store.ts
 *
 * Shared staff PIN persistence helper.
 *
 * Ordering (idempotent, non-destructive fallback):
   1. Write compatibility records (terminal_device_staff) FIRST — so that
      existing valid PINs continue working during the migration window.
   2. Then write the canonical credential:
      a. If the RPC `set_staff_pin_credential` is available (migration applied)
         → call it via supaAdmin.rpc().
      b. Otherwise → direct upsert into staff_pins (fallback for pre-migration
         deployments; behaves identically to the previous inline code).
   3. Update profiles.has_pin accordingly.
 *
 * The function never returns PIN salt or hash to the caller. It only signals
 * success/failure with a short message.
 */

import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { StaffIdentity, staffIdentityUids } from '@/lib/staff-identity';
import { createPinHash } from '@/lib/admin-auth';
import { maskIdentifier } from '@/lib/pin-credentials';
import { terminalPinAttemptLimiter } from '@/lib/pin-credentials';

export interface StorePinOptions {
  deviceId?: string;
  markReset?: boolean;
  logTag: string;
  uidLabel: string;
}

export interface StorePinResult {
  success: boolean;
  error?: string;
  rpcUsed?: boolean; // true if set_staff_pin_credential RPC was used
}

/**
 * Persists a staff PIN credential.
 *
 * Steps:
   1. If credential is null → remove all PIN records (staff_pins + terminal_device_staff + profiles.has_pin).
   2. If credential is present:
      a. Write compatibility rows into terminal_device_staff FIRST.
      b. Then attempt the canonical write:
         - Try supaAdmin.rpc('set_staff_pin_credential', ...) first.
         - If the RPC does not exist or errors, fall back to a direct upsert
           into public.staff_pins (same columns, onConflict uid).
      c. Update profiles.has_pin = true.
 */
export async function storePinCredential(
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>,
  identity: StaffIdentity,
  credential: { salt: string; hash: string } | null,
  options: StorePinOptions
): Promise<StorePinResult> {
  const uids = staffIdentityUids(identity);
  const nowIso = new Date().toISOString();

  // ---- 1) Removal mode: credential is null ------------------------------
  if (!credential) {
    // Delete from canonical staff_pins
    const { data: delData, error: delErr } = await supaAdmin
      .from('staff_pins')
      .delete()
      .eq('uid', identity.supabaseId);
    if (delErr) {
      console.error(options.logTag, {
        uid: options.uidLabel,
        staffPins: delErr.message || null,
      });
    }

    // Clear compatibility rows in terminal_device_staff
    const { data: devData, error: devErr } = await supaAdmin
      .from('terminal_device_staff')
      .update({
        pin_salt: null,
        pin_hash: null,
        pin_updated_at: null,
        pin_reset_at: null,
      })
      .in('uid', uids);
    if (devErr) {
      console.error(options.logTag, {
        uid: options.uidLabel,
        terminal: devErr.message || null,
      });
    }

    // Mark profile as having no PIN
    await supaAdmin
      .from('profiles')
      .update({ has_pin: false, updated_at_ms: Date.now() })
      .eq('id', identity.supabaseId);

    return { success: true };
  }

  // ---- 2) Write compatibility records FIRST (terminal_device_staff) ---
  const { error: devErr } = await supaAdmin
    .from('terminal_device_staff')
    .update({
      pin_salt: credential.salt,
      pin_hash: credential.hash,
      pin_updated_at: nowIso,
      ...(options.markReset ? { pin_reset_at: nowIso } : {}),
    })
    .in('uid', uids);
  if (devErr) {
    console.error(options.logTag, {
      uid: options.uidLabel,
      terminal: devErr.message || 'unknown terminal error',
    });
    // Non-destructive: we log but continue; the canonical record is authoritative.
  }

  // ---- 3) Canonical write: RPC when available, direct fallback otherwise --
  let rpcUsed = false;
  let directErr: Error | null = null;

  try {
    // Attempt the new RPC (migration: set_staff_pin_credential).
    // If the RPC does not exist, Supabase will throw a descriptive error.
    // If it exists but the caller lacks permission, it will also throw,
    // and we fall through to the direct fallback below.
    const { error: rpcErr } = await supaAdmin.rpc('set_staff_pin_credential', {
      p_uid: identity.supabaseId,
      p_salt: credential.salt,
      p_hash: credential.hash,
      p_algorithm: 'scrypt',
      p_credential_version: 1,
      p_updated_by: options.uidLabel,
    });

    if (rpcErr) {
      // RPC exists but returned an error — intentionally fall through to direct upsert.
      // Do not re-throw; the direct fallback is the safe path for pre-migration deployments.
      directErr = rpcErr;
    } else {
      // RPC succeeded.
      rpcUsed = true;
    }
  } catch (e: any) {
    // RPC either does not exist or another unexpected error occurred.
    // Fall back to direct upsert (non-destructive for pre-migration deployments).
    directErr = new Error(
      e?.message || 'RPC unavailable; using direct fallback.'
    );
  }

  // Direct fallback: upsert into staff_pins (same schema as the RPC would write).
  if (!rpcUsed) {
    const { error: upsertErr } = await supaAdmin.from('staff_pins').upsert(
      {
        uid: identity.supabaseId,
        pin_salt: credential.salt,
        pin_hash: credential.hash,
        algorithm: 'scrypt',
        credential_version: 1,
        updated_at: nowIso,
        updated_by: options.uidLabel,
        disabled_at: null,
      },
      { onConflict: 'uid' }
    );
    // The RPC error only explains why we entered the fallback. It must not
    // remain a failure when the canonical direct upsert succeeds.
    directErr = upsertErr ?? null;
  }

  if (directErr) {
    console.error(options.logTag, {
      uid: options.uidLabel,
      staffPins: directErr.message || (directErr as any).detail || 'unknown',
    });
    return {
      success: false,
      error:
        'Could not update the PIN. Please try again.' as const,
    };
  }

  // ---- 4) Update profiles.has_pin ---------------------------------------
  try {
    await supaAdmin
      .from('profiles')
      .update({ has_pin: true, updated_at_ms: Date.now() })
      .eq('id', identity.supabaseId);
  } catch (profilesErr: any) {
    console.error(options.logTag, {
      uid: options.uidLabel,
      profiles: profilesErr.message || 'unknown profiles error',
    });
    // Do not return failure here — the credential records (terminal_device_staff + staff_pins)
    // may already be written. Returning success lets the API endpoint respond positively
    // while the profile flag lags; this is non-destructive and the flag can be retried.
    // The important thing is the credential records are persisted.
  }

  return {
    success: true,
    rpcUsed,
  };
}
