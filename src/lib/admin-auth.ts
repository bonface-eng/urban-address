import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import * as admin from '@/lib/db/admin';
import { getAdminApp, getDbAdmin } from '@/lib/db/admin';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

export const VALID_STAFF_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'MANAGER',
  'SUPERVISOR',
  'CASHIER',
  'STOREKEEPER',
  'ATTENDANT',
  'KITCHEN',
] as const;

export interface VerifiedAdminCaller {
  uid: string;
  email: string;
  role: string;
  isSuperAdmin: boolean;
  isPrimarySuperAdmin: boolean;
  app: admin.app.App;
  auth: admin.auth.Auth;
  db: admin.firestore.Firestore;
}

function getPinPepper(): string {
  const configured = process.env.STAFF_PIN_PEPPER?.trim();
  if (configured && configured !== '[SENSITIVE]') return configured;
  const fallback = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (fallback) return fallback;
  return 'uax-terminal-pin-v2';
}

export function createPinHash(pin: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pin, salt + getPinPepper(), 64).toString('hex');
  return { salt, hash };
}

export function verifyPinHash(pin: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const expected = Buffer.from(expectedHash, 'hex');
  const actual = scryptSync(pin, salt + getPinPepper(), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Verifies a caller's identity via Bearer access token (or SSR session cookie fallback)
 * and checks ADMIN (or optional MANAGER/SUPERVISOR) authorization against Supabase
 * `public.profiles` and `public.admins` — with NO daily OTP or legacy claim blockers.
 */
export async function verifyAdminCaller(
  tokenOrNull?: string | null,
  options?: { allowManagers?: boolean }
): Promise<VerifiedAdminCaller> {
  const app = getAdminApp();
  const auth = admin.auth(app);
  const db = getDbAdmin();
  const supaAdmin = getSupabaseAdminClient();

  let uid = '';
  let email = '';

  const cleanToken = typeof tokenOrNull === 'string' ? tokenOrNull.trim() : '';
  if (cleanToken) {
    const decoded = await auth.verifyIdToken(cleanToken);
    uid = decoded.uid;
    email = String(decoded.email || '').trim().toLowerCase();
  } else {
    const serverSupa = await createSupabaseServerClient();
    const { data, error } = await serverSupa.auth.getUser();
    if (error || !data?.user) {
      throw new Error('ADMIN_AUTH_TOKEN_REQUIRED');
    }
    uid = data.user.id;
    email = String(data.user.email || '').trim().toLowerCase();
  }

  const profileResult = await supaAdmin
    .from('profiles')
    .select('id, uid, email, role, is_super_admin, disabled, status, account_type, approval_status')
    .or(`id.eq.${uid},uid.eq.${uid}`)
    .maybeSingle();

  const profileRow = profileResult.data;
  const effectiveUid = String(profileRow?.id || uid);
  const isPrimarySuperAdmin = effectiveUid === PRIMARY_SUPER_ADMIN_ID;
  if (profileRow?.disabled === true || profileRow?.status === 'suspended' || profileRow?.status === 'deactivated' || profileRow?.status === 'deleted') {
    throw new Error('ACCOUNT_DISABLED');
  }
  const approvalStatus = String(profileRow?.approval_status || 'legacy').toLowerCase();
  if (String(profileRow?.account_type || '').toUpperCase() === 'STAFF' && !['approved', 'legacy'].includes(approvalStatus)) {
    throw new Error(approvalStatus === 'pending' ? 'ACCOUNT_PENDING_APPROVAL' : 'ACCOUNT_NOT_APPROVED');
  }

  const role = String(profileRow?.role || '').toUpperCase();
  const accountActive = profileRow?.disabled !== true &&
    ['active', null, undefined].includes(profileRow?.status) &&
    ['approved', 'legacy'].includes(approvalStatus);
  const isSuperAdmin = isPrimarySuperAdmin || (
    role === 'SUPER_ADMIN' && profileRow?.is_super_admin === true &&
    accountActive
  );
  const isAdmin = isSuperAdmin || (role === 'ADMIN' && accountActive);
  const isManager = options?.allowManagers && ['MANAGER', 'SUPERVISOR'].includes(role) &&
    accountActive;

  if (!isAdmin && !isManager) {
    throw new Error('ADMIN_PRIVILEGES_REQUIRED');
  }

  return {
    uid: effectiveUid,
    email: String(profileRow?.email || email).trim().toLowerCase(),
    role: isSuperAdmin ? 'SUPER_ADMIN' : isAdmin ? 'ADMIN' : role,
    isSuperAdmin,
    isPrimarySuperAdmin,
    app,
    auth,
    db,
  };
}

export async function authorizeAdminRequest(
  request: NextRequest,
  options?: { allowManagers?: boolean }
): Promise<VerifiedAdminCaller | null> {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  try {
    return await verifyAdminCaller(token || null, options);
  } catch {
    return null;
  }
}
