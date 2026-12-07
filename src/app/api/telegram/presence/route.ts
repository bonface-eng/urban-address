import { NextRequest, NextResponse } from 'next/server';
import * as admin from '@/lib/db/admin';
import { getAdminApp, getDbAdmin } from '@/lib/db/admin';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const header = request.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

    const decoded = await admin.auth(getAdminApp()).verifyIdToken(token);
    const db = getDbAdmin();
    const profileSnap = await db.collection('users').doc(decoded.uid).get();
    const profile = profileSnap.data() || {};
    const approval = String(profile.approvalStatus || 'legacy').toLowerCase();
    if (profile.disabled === true || (profile.status && profile.status !== 'active') || (String(profile.accountType || '').toUpperCase() === 'STAFF' && !['approved', 'legacy'].includes(approval))) return NextResponse.json({ error: 'Active account approval is required.' }, { status: 403 });
    const rawRole = String(profile.role || 'CLIENT').toUpperCase();
    const isAdmin = decoded.uid === PRIMARY_SUPER_ADMIN_ID || ['ADMIN', 'SUPER_ADMIN'].includes(rawRole);
    const role = isAdmin ? 'ADMIN' : rawRole;
    const category = isAdmin ? 'ADMIN' : role === 'CLIENT' ? 'CUSTOMER' : 'STAFF';
    const now = Date.now();

    await db.collection('telegram_presence').doc(decoded.uid).set({
      uid: decoded.uid,
      email: String(decoded.email || '').slice(0, 254),
      displayName: String(profile.displayName || decoded.name || decoded.email || 'Unnamed account').replace(/[<>\r\n]/g, ' ').slice(0, 100),
      role,
      category,
      lastSeenAt: now,
      updatedAt: now,
    }, { merge: true });

    return NextResponse.json({ ok: true, category, lastSeenAt: now });
  } catch {
    return NextResponse.json({ error: 'Unable to record active session.' }, { status: 401 });
  }
}
