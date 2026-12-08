import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase/server';
import { getRoleHomeRoute } from '@/lib/role-routing';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function resolveSafeNext(
  rawNext: string | null | undefined,
  rawRedirect: string | null | undefined,
  upperRole: string,
  isRoot: boolean,
  roleHome: string
): string {
  if (
    rawNext &&
    rawNext.startsWith('/') &&
    !rawNext.startsWith('//') &&
    !rawNext.includes('\\')
  ) {
    if (upperRole === 'CLIENT' && !isRoot) {
      if (rawNext === '/' || rawNext.startsWith('/client/')) {
        return rawNext;
      }
      return '/';
    }
    if (rawNext === '/dashboard' && roleHome !== '/dashboard') {
      return roleHome;
    }
    return rawNext;
  }

  if (
    rawRedirect &&
    rawRedirect.startsWith('/client/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.includes('\\')
  ) {
    return rawRedirect;
  }

  return roleHome;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const email = String(body.email ?? '').trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const nextParam = typeof body.next === 'string' ? body.next : null;
    const redirectParam = typeof body.redirect === 'string' ? body.redirect : null;

    if (!email || !EMAIL_PATTERN.test(email) || email.length > 254) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.', field: 'email' },
        { status: 400 }
      );
    }

    if (!password || password.length > 128) {
      return NextResponse.json(
        { error: 'Please enter your password.', field: 'password' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      const msg = (error?.message || '').toLowerCase();
      if (msg.includes('banned') || msg.includes('disabled')) {
        return NextResponse.json(
          { error: 'This account has been suspended. Please contact an administrator.' },
          { status: 403 }
        );
      }
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const supaAdmin = getSupabaseAdminClient();
    const { data: profileRow } = await supaAdmin
      .from('profiles')
      .select('id, email, display_name, role, is_super_admin, assigned_units, disabled, status, account_type, approval_status, rejection_reason')
      .eq('id', data.user.id)
      .maybeSingle();

    const isPrimary = data.user.id === PRIMARY_SUPER_ADMIN_ID;
    if (profileRow?.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(String(profileRow?.status || ''))) {
      await supabase.auth.signOut().catch(() => undefined);
      return NextResponse.json(
        { error: 'This account has been suspended. Please contact an administrator.' },
        { status: 403 }
      );
    }

    const approvalStatus = String(profileRow?.approval_status || 'legacy').toLowerCase();
    const accountType = String(profileRow?.account_type || '').toUpperCase();
    if (accountType === 'STAFF' && approvalStatus === 'pending') {
      const displayName = profileRow?.display_name || data.user.user_metadata?.display_name || data.user.user_metadata?.full_name || email.split('@')[0] || 'Urban Member';
      return NextResponse.json({
        ok: true,
        user: { id: data.user.id, email: data.user.email || email, displayName },
        approvalStatus: 'pending',
        redirectTo: '/',
        message: 'Your staff access request is still awaiting Primary Super Admin approval. Staff and POS features remain unavailable until it is approved.',
      });
    }
    if (accountType === 'STAFF' && !['approved', 'legacy'].includes(approvalStatus)) {
      await supabase.auth.signOut().catch(() => undefined);
      return NextResponse.json({
        error: approvalStatus === 'pending'
          ? 'Your staff account is waiting for Primary Super Admin approval.'
          : approvalStatus === 'rejected' && profileRow?.rejection_reason
            ? `Your staff request was rejected: ${profileRow.rejection_reason}`
            : 'This staff account is not approved. Please contact the Primary Super Admin.',
        code: approvalStatus === 'pending' ? 'ACCOUNT_PENDING_APPROVAL' : 'ACCOUNT_NOT_APPROVED',
      }, { status: 403 });
    }

    const isSuper = isPrimary || (profileRow?.role === 'SUPER_ADMIN' && profileRow?.is_super_admin === true);
    const upperRole = String(profileRow?.role || (isPrimary ? 'SUPER_ADMIN' : 'CLIENT')).toUpperCase();
    const displayName =
      profileRow?.display_name ||
      data.user.user_metadata?.display_name ||
      data.user.user_metadata?.full_name ||
      email.split('@')[0] ||
      'Urban Member';

    if (!profileRow && !isPrimary) {
      const { error: insertError } = await supaAdmin.from('profiles').insert({
        id: data.user.id,
        uid: data.user.id,
        firebase_id: data.user.id,
        email,
        display_name: displayName,
        role: 'CLIENT',
        account_type: 'CLIENT',
        loyalty_points: 0,
        total_spent: 0,
        created_at_ms: Date.now(),
      });
      if (insertError) {
        console.warn('[API_AUTH_SIGNIN] fallback profile insert warning:', insertError.message);
      }
    }

    const roleHome = getRoleHomeRoute({
      role: upperRole,
      email,
      isSuperAdmin: isSuper,
      assignedUnits: Array.isArray(profileRow?.assigned_units) ? profileRow.assigned_units : undefined,
    });

    const redirectTo = resolveSafeNext(nextParam, redirectParam, upperRole, isSuper, roleHome);

    return NextResponse.json({
      ok: true,
      user: {
        id: data.user.id,
        email: data.user.email || email,
        displayName,
      },
      redirectTo,
    });
  } catch (error) {
    console.error('[API_AUTH_SIGNIN]', error);
    return NextResponse.json(
      { error: 'We could not sign you in right now. Please try again.' },
      { status: 500 }
    );
  }
}
