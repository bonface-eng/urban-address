/* eslint-disable @typescript-eslint/no-unused-vars */

import type { SupabaseClient } from '@supabase/supabase-js';

/** Every possible identifier column in the profiles table, in preferred order. */
export const PROFILE_LOOKUP_COLUMNS = ['id', 'uid', 'firebase_id', 'email'] as const;

/** Regex for valid identifier characters — used to validate/trim input, not reject it. */
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.@:+\-]{1,180}$/;

/** Normalized staff identity from a database profile row. */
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

/** Raw profile row from the database. */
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

/**
 * Looks up a profile by each identifier column separately instead of using a
 * raw PostgREST `or()` filter, so untrusted input cannot alter the filter.
 * Order: id → uid → firebase_id → email (if contains @).
 * Uses .maybeSingle() per column so a legacy non-UUID `id` value doesn't block
 * subsequent lookups at `uid` or `firebase_id`.
 */
export async function resolveStaffIdentity(
  supaAdmin: SupabaseClient,
  identifier: string | null | undefined
): Promise<StaffIdentity | null> {
  const value = String(identifier || '').trim();
  if (!value || !SAFE_IDENTIFIER.test(value)) return null;

  const columns: Array<keyof ProfileRow> = ['id', 'uid', 'firebase_id'];
  if (value.includes('@')) columns.push('email');

  for (const column of columns) {
    const { data, error } = await supaAdmin
      .from('profiles')
      .select('id, uid, firebase_id, email, display_name, role, account_type, approval_status, status, disabled')
      .eq(column, value)
      .maybeSingle();
    if (error) continue; // e.g. id.eq with a legacy non-UUID value — try the next column.
    const identity = normalize(data as ProfileRow | null);
    if (identity) return identity;
  }

  return null;
}

/** Every identifier form under which a PIN credential may have been stored. */
export function staffIdentityUids(
  identity: StaffIdentity,
  rawIdentifier?: string
): string[] {
  return Array.from(new Set([
    String(rawIdentifier || '').trim(),
    identity.supabaseId,
    identity.uid,
    identity.firebaseId,
    identity.email,
  ].filter(Boolean)));
}

/** Stored PIN credential source types. */
export interface StoredPinCredential {
  salt: string;
  hash: string;
  source: 'staff_pins' | 'terminal_device_staff' | 'legacy_terminal_member';
  uid: string;
}

/** Legacy document snapshot for compatibility reads. */
interface LegacyDocSnapshot {
  exists: boolean;
  get: (field: string) => unknown;
}

/** Legacy document reference for Firestore-era member records. */
interface LegacyDocReference {
  get: () => Promise<LegacyDocSnapshot>;
  collection: (name: string) => { doc: (id: string) => LegacyReference; };
}

interface LegacyReference {
  get: () => Promise<LegacyDocSnapshot>;
}

/** Legacy collection reference for Firestore subcollections. */
interface LegacyCollectionReference {
  doc: (id: string) => LegacyDocReference;
}

/** Legacy DB-like interface for optional Firestore reads. */
interface LegacyDbLike {
  collection: (name: string) => LegacyCollectionReference;
}

/** A single credential row from the database. */
type CredentialRow = Record<string, unknown>;

/**
 * Safely convert a database field to string, treating null/undefined as empty.
 * Ensures String(undefined) becomes "" not "undefined".
 */
function safeText(value: unknown): string {
  return value != null ? String(value) : '';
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
        salt: safeText(row.pin_salt),
        hash: safeText(row.pin_hash),
        source: 'staff_pins',
        uid: safeText(row.uid) || uid,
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
          salt: safeText(row.pin_salt),
          hash: safeText(row.pin_hash),
          source: 'terminal_device_staff',
          uid: safeText(row.uid) || uid,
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
            salt: safeText(snap.get('pinSalt')),
            hash: safeText(snap.get('pinHash')),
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

/** Normalize a database row into a canonical StaffIdentity. */
function normalize(row: ProfileRow | null | undefined): StaffIdentity | null {
  if (!row) return null;

  const supabaseId = safeText(row.id).trim();
  if (!supabaseId) return null; // canonical UUID is required

  return {
    supabaseId,
    uid: safeText(row.uid) || supabaseId,
    firebaseId: safeText(row.firebase_id) || safeText(row.uid) || supabaseId,
    email: safeText(row.email).trim().toLowerCase(),
    displayName: safeText(row.display_name) || safeText(row.email) || supabaseId,
    role: safeText(row.role).toUpperCase(),
    accountType: safeText(row.account_type).toUpperCase(),
    approvalStatus: safeText(row.approval_status).toLowerCase(),
    status: safeText(row.status).toLowerCase(),
    disabled: row.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(safeText(row.status).toLowerCase()),
  };
}

/**
 * Rejects accounts that must not use staff/PIN access.
 * Errors thrown are caught by the API route and mapped to HTTP 403 responses.
 */
export function assertStaffAccessAllowed(identity: StaffIdentity): void {
  if (identity.disabled) throw new Error('ACCOUNT_DISABLED');
  if (identity.accountType === 'STAFF' && !['approved', 'legacy'].includes(identity.approvalStatus)) {
    throw new Error(identity.approvalStatus === 'pending' ? 'ACCOUNT_PENDING_APPROVAL' : 'ACCOUNT_NOT_APPROVED');
  }
}