/**
 * src/lib/staff-identity.ts
 *
 * Resolves a staff member from any identifier form used by the application
 * (Supabase UUID, legacy Firebase UID, profiles.uid, or email) to one canonical
 * identity. All PIN reads and writes use this resolution so credentials can no
 * longer be stored under two different identifiers for the same person.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

const SAFE_IDENTIFIER = /^[A-Za-z0-9_.@:+\-]{1,180}$/;

export interface StaffIdentity {
  /** profiles.id — the canonical UUID used for database writes. */
  supabaseId: string;
  /** profiles.uid — the uid exposed to the browser / legacy systems. */
  uid: string;
  firebaseId: string;
  email: string;
  displayName: string;
  role: string;
  accountType: string;
  approvalStatus: string;
  status: string;
  disabled: boolean;
}

interface ProfileRow {
  id?: string | null;
  uid?: string | null;
  firebase_id?: string | null;
  email?: string | null;
  display_name?: string | null;
  role?: string | null;
  account_type?: string | null;
  approval_status?: string | null;
  status?: string | null;
  disabled?: boolean | null;
}

function normalize(row: ProfileRow | null | undefined): StaffIdentity | null {
  if (!row) return null;
  const supabaseId = String(row.id || '').trim();
  if (!supabaseId) return null;
  return {
    supabaseId,
    uid: String(row.uid || supabaseId),
    firebaseId: String(row.firebase_id || row.uid || supabaseId),
    email: String(row.email || '').trim().toLowerCase(),
    displayName: String(row.display_name || row.email || supabaseId).slice(0, 120),
    role: String(row.role || '').toUpperCase(),
    accountType: String(row.account_type || '').toUpperCase(),
    approvalStatus: String(row.approval_status || 'legacy').toLowerCase(),
    status: String(row.status || 'active').toLowerCase(),
    disabled: row.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(String(row.status || '').toLowerCase()),
  };
}

/**
 * Looks up a profile by each identifier column separately instead of using a
 * raw PostgREST `or()` filter, so untrusted input cannot alter the filter.
 */
export async function resolveStaffIdentity(
  supaAdmin: SupabaseClient,
  identifier: string | null | undefined
): Promise<StaffIdentity | null> {
  const value = String(identifier || '').trim();
  if (!value || !SAFE_IDENTIFIER.test(value)) return null;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const columns: Array<keyof ProfileRow> = [];
  if (isUuid) columns.push('id');
  columns.push('uid', 'firebase_id');
  if (value.includes('@')) columns.push('email');

  for (const column of columns) {
    const { data, error } = await supaAdmin
      .from('profiles')
      .select('id, uid, firebase_id, email, display_name, role, account_type, approval_status, status, disabled')
      .eq(column, value)
      .maybeSingle();
    // A database/API-key/schema failure is not evidence that the person is
    // not staff. Propagate it so the route can return a service-unavailable
    // response instead of the misleading "valid staff account required" 403.
    if (error) {
      throw new Error('STAFF_PROFILE_LOOKUP_UNAVAILABLE');
    }
    const identity = normalize(data as ProfileRow | null);
    if (identity) return identity;
  }
  return null;
}

/** Every identifier form under which a PIN credential may have been stored. */
export function staffIdentityUids(identity: StaffIdentity, rawIdentifier?: string): string[] {
  return Array.from(new Set([
    String(rawIdentifier || '').trim(),
    identity.supabaseId,
    identity.uid,
    identity.firebaseId,
    identity.email,
  ].filter(Boolean)));
}

export interface StoredPinCredential {
  salt: string;
  hash: string;
  source: 'staff_pins' | 'terminal_device_staff' | 'legacy_terminal_member';
  uid: string;
}

interface LegacyDocSnapshot {
  exists: boolean;
  get: (field: string) => unknown;
}

interface LegacyDocReference {
  get: () => Promise<LegacyDocSnapshot>;
  collection: (name: string) => { doc: (id: string) => LegacyDocReference };
}

interface LegacyCollectionReference {
  doc: (id: string) => LegacyDocReference;
}

interface LegacyDbLike {
  collection: (name: string) => LegacyCollectionReference;
}

type CredentialRow = Record<string, unknown>;

function text(value: unknown): string {
  return String(value || '');
}

/**
 * Collects every credential belonging to the staff member. `staff_pins` is
 * canonical; terminal records are retained as compatibility sources so
 * existing PINs keep working after identity-format migrations.
 */
export async function getStoredPinCredentials(
  supaAdmin: SupabaseClient,
  identity: StaffIdentity,
  options: { rawIdentifier?: string; deviceId?: string; db?: LegacyDbLike } = {}
): Promise<StoredPinCredential[]> {
  const uids = staffIdentityUids(identity, options.rawIdentifier);
  const found: StoredPinCredential[] = [];
  const seen = new Set<string>();

  const add = (record: StoredPinCredential | null) => {
    if (!record?.salt || !record.hash) return;
    const key = `${record.source}:${record.salt}:${record.hash}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(record);
  };

  for (const uid of uids) {
    const { data, error } = await supaAdmin
      .from('staff_pins')
      .select('uid, pin_salt, pin_hash')
      .eq('uid', uid)
      .limit(1);
    if (error) continue;
    for (const row of (data || []) as CredentialRow[]) {
      add({
        salt: text(row.pin_salt),
        hash: text(row.pin_hash),
        source: 'staff_pins',
        uid: text(row.uid) || uid,
      });
    }
  }

  // Once a canonical credential exists, compatibility records must not be able
  // to resurrect a PIN that was subsequently replaced or removed.
  if (found.length > 0) return found;

  if (options.deviceId) {
    for (const uid of uids) {
      const { data, error } = await supaAdmin
        .from('terminal_device_staff')
        .select('uid, pin_salt, pin_hash')
        .eq('device_id', options.deviceId)
        .eq('uid', uid)
        .limit(1);
      if (error) continue;
      for (const row of (data || []) as CredentialRow[]) {
        add({
          salt: text(row.pin_salt),
          hash: text(row.pin_hash),
          source: 'terminal_device_staff',
          uid: text(row.uid) || uid,
        });
      }
    }

    // Firestore-era member documents used camelCase fields. The compatibility
    // layer reads them from the same table, but older deployments may still
    // expose them through the subcollection path.
    if (options.db) {
      const deviceRef = options.db.collection('terminal_devices').doc(options.deviceId);
      for (const uid of uids) {
        try {
          const snap = await deviceRef.collection('staff_members').doc(uid).get();
          if (!snap.exists) continue;
          add({
            salt: text(snap.get('pinSalt')),
            hash: text(snap.get('pinHash')),
            source: 'legacy_terminal_member',
            uid,
          });
        } catch {
          // A missing legacy record is not an error; canonical records still apply.
        }
      }
    }
  }

  return found;
}

/** Rejects accounts that must not use staff/PIN access. */
export function assertStaffAccessAllowed(identity: StaffIdentity): void {
  if (identity.disabled) throw new Error('ACCOUNT_DISABLED');
  if (identity.accountType === 'STAFF' && !['approved', 'legacy'].includes(identity.approvalStatus)) {
    throw new Error(identity.approvalStatus === 'pending' ? 'ACCOUNT_PENDING_APPROVAL' : 'ACCOUNT_NOT_APPROVED');
  }
}
