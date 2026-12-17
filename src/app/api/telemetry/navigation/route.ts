import { NextRequest, NextResponse } from 'next/server';
import * as admin from '@/lib/db/admin';
import { getAdminApp, getDbAdmin } from '@/lib/db/admin';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAFF_ROLES = new Set(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN']);

function safePath(value: unknown) {
  const path = typeof value === 'string' ? value.trim() : '';
  if (!path.startsWith('/') || path.length > 160 || path.startsWith('//') || path.includes('..')) return null;
  return path.split('?')[0].split('#')[0] || '/';
}

export async function POST(request: NextRequest) {
  try {
    const header = request.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    const decoded = await admin.auth(getAdminApp()).verifyIdToken(token);
    // Use the canonical Supabase UUID (sub); fall back to legacy uid if sub is absent.
    // This prevents profile lookups from failing when the token uses a Firebase‑mapped uid.
    const supabaseId = String(decoded.sub || decoded.uid || '');

    const db = getDbAdmin();

    // Resolve staff identity so we can verify roles/approvals against profiles.
    let staffIdentity: { role: string; disabled: boolean } | null = null;
    if (supabaseId) {
      const { data, error } = await getSupabaseAdminClient()
        .from('profiles')
        .select('role, disabled')
        .eq('id', supabaseId)
        .maybeSingle();
      if (!error && data) {
        staffIdentity = { role: String(data.role || ''), disabled: data.disabled === true };
      }
    }

    // If we cannot identify the user or they are not a staff member, do not block the page.
    if (!staffIdentity || !STAFF_ROLES.has(staffIdentity.role) || staffIdentity.disabled) {
      // Still parse the body so we don't leak error differences that could be used for fingerprinting.
      try { await request.json(); } catch {}
      return NextResponse.json({ ok: true, skipped: true, logged: false }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const body = await request.json();
    const fromPath = safePath(body?.fromPath);
    const toPath = safePath(body?.toPath);
    if (!toPath || !fromPath || fromPath === toPath) {
      return NextResponse.json({ ok: true, skipped: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const now = Date.now();
    const stateRef = db.collection('staff_navigation_state').doc(supabaseId);
    const eventRef = db.collection('staff_navigation_logs').doc();

    let shouldLog = false;
    try {
      const txResult = await db.runTransaction(async transaction => {
        const state = await transaction.get(stateRef);
        const previousPath = String(state.get('lastPath') || '');
        const previousAt = Number(state.get('lastAt') || 0);
        if (previousPath === toPath && now - previousAt < 15_000) return false;
        transaction.set(stateRef, { lastPath: toPath, lastAt: now, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        const staffName = staffIdentity.role ? `${staffIdentity.role}` : '';
        const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.slice(0, 80) : null;
        transaction.create(eventRef, {
          userId: supabaseId,
          staffName,
          role: staffIdentity.role,
          fromPath,
          toPath,
          createdAt: now,
        });
        const auditRef = db.collection('audit_logs').doc();
        transaction.create(auditRef, {
          action: 'STAFF_PAGE_NAVIGATION',
          userId: supabaseId,
          details: `${staffName} (${staffIdentity.role}) navigated from ${fromPath} to ${toPath}.`,
          fromPath,
          toPath,
          deviceId,
          timestamp: now,
          severity: 'INFO',
        });
        return true;
      });
      shouldLog = txResult === true;
    } catch (txError) {
      // Transaction failed (e.g. missing collections, emulated transaction race);
      // do not block workspace navigation.
      console.warn('[STAFF_NAVIGATION_TX]', (txError as Error).message);
      shouldLog = false;
    }

    // Navigation logging is persisted above; no external notification required.

    return NextResponse.json({ ok: true, logged: shouldLog }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    // Never block workspace access if telemetry fails.
    console.error('[STAFF_NAVIGATION_LOG]', error);
    return NextResponse.json({ ok: true, skipped: true, logged: false }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
