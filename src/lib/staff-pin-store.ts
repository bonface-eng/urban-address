/**
 * Canonical staff PIN persistence.
 *
 * Supabase RPCs perform the credential, compatibility-row and profile-flag
 * changes transactionally. We deliberately do not fall back to direct writes:
 * a permission or schema error must never be reported as a successful PIN save.
 */
import type { getSupabaseAdminClient } from '@/lib/supabase/admin';
import type { StaffIdentity } from '@/lib/staff-identity';
import { staffIdentityUids } from '@/lib/staff-identity';

export interface StorePinOptions {
  deviceId?: string;
  markReset?: boolean;
  logTag: string;
  uidLabel: string;
}

export interface StorePinResult {
  success: boolean;
  error?: string;
  rpcUsed?: boolean;
}

export async function storePinCredential(
  supaAdmin: ReturnType<typeof getSupabaseAdminClient>,
  identity: StaffIdentity,
  credential: { salt: string; hash: string } | null,
  options: StorePinOptions
): Promise<StorePinResult> {
  if (!credential) {
    // Clear all known legacy Supabase terminal copies before deleting the
    // canonical row. If this fails, keep the canonical PIN active so an old
    // compatibility copy cannot unexpectedly become valid again.
    const { error: compatibilityError } = await supaAdmin
      .from('terminal_device_staff')
      .update({
        pin_salt: null,
        pin_hash: null,
        pin_updated_at: null,
        pin_reset_at: null,
      })
      .in('uid', staffIdentityUids(identity));

    if (compatibilityError) {
      console.error(options.logTag, {
        uid: options.uidLabel,
        category: 'COMPATIBILITY_CLEAR_FAILED',
        message: compatibilityError.message,
      });
      return { success: false, error: 'Could not safely clear the PIN. No changes were applied.' };
    }

    const { error } = await supaAdmin.rpc('clear_staff_pin_credential', {
      p_uid: identity.supabaseId,
    });
    if (error) {
      console.error(options.logTag, {
        uid: options.uidLabel,
        category: 'CANONICAL_CLEAR_FAILED',
        message: error.message,
      });
      return { success: false, error: 'Could not safely clear the PIN. Please try again.' };
    }

    return { success: true, rpcUsed: true };
  }

  const { error } = await supaAdmin.rpc('set_staff_pin_credential', {
    p_uid: identity.supabaseId,
    p_salt: credential.salt,
    p_hash: credential.hash,
    p_algorithm: 'scrypt',
    p_credential_version: 1,
    p_updated_by: options.uidLabel,
  });

  if (error) {
    console.error(options.logTag, {
      uid: options.uidLabel,
      category: 'CANONICAL_WRITE_FAILED',
      message: error.message,
    });
    return {
      success: false,
      error: 'Could not save the PIN. Please check that your staff account is active and try again.',
    };
  }

  if (options.markReset) {
    const { error: resetMarkError } = await supaAdmin
      .from('terminal_device_staff')
      .update({ pin_reset_at: new Date().toISOString() })
      .eq('uid', identity.supabaseId);
    if (resetMarkError) {
      // The canonical credential has already been safely committed. Reset
      // timestamp is metadata only and must not misreport credential failure.
      console.warn(options.logTag, {
        uid: options.uidLabel,
        category: 'RESET_TIMESTAMP_NOT_UPDATED',
        message: resetMarkError.message,
      });
    }
  }

  return { success: true, rpcUsed: true };
}
