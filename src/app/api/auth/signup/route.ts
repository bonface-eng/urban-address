import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase/server';
import { getRoleHomeRoute } from '@/lib/role-routing';
import { notifyPrimaryStaffRequest } from '@/lib/staff-notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TERMS_VERSION = '2024-08';

function normalizeStaffPhone(value: string): string | null {
  const compact = value.replace(/[\s().-]/g, '');
  if (/^0[17]\d{8}$/.test(compact)) return `+254${compact.slice(1)}`;
  if (/^254[17]\d{8}$/.test(compact)) return `+${compact}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

function getPasswordStrengthScore(password: string): number {
  let strength = 0;
  if (password.length >= 8) strength += 25;
  if (/[A-Z]/.test(password)) strength += 25;
  if (/[0-9]/.test(password)) strength += 25;
  if (/[^A-Za-z0-9]/.test(password)) strength += 25;
  return strength;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const fullName = String(body.fullName ?? body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const phoneNumberInput = String(body.phoneNumber ?? '').trim();
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
    const acceptTerms = body.acceptTerms === true;
    const marketingOptIn = body.marketingOptIn === true;
    const requestedRole = String(body.requestedRole || '').trim().toUpperCase();
    const requestsStaff = body.accountType === 'STAFF' && requestedRole !== 'CLIENT';
    const requestedUnits: string[] = Array.isArray(body.requestedUnits) ? [...new Set<string>((body.requestedUnits as unknown[]).map((unit) => String(unit).toUpperCase()))] : [];
    const allowedRoles = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN'];
    const allowedUnits = ['LOUNGE', 'STORE', 'CARWASH'];
    if (requestsStaff && (!allowedRoles.includes(requestedRole) || requestedUnits.length === 0 || requestedUnits.some((unit: string) => !allowedUnits.includes(unit)))) {
      return NextResponse.json({ error: 'Select a valid requested staff role and at least one business unit.' }, { status: 400 });
    }
    const phoneNumber = requestsStaff ? normalizeStaffPhone(phoneNumberInput) : null;
    if (requestsStaff && !phoneNumber) {
      return NextResponse.json({ error: 'Enter a valid phone number, such as 0712345678 or +254712345678.', field: 'phoneNumber' }, { status: 400 });
    }

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return NextResponse.json(
        { error: 'Please enter your full name (2–100 characters).', field: 'fullName' },
        { status: 400 }
      );
    }

    if (!email || !EMAIL_PATTERN.test(email) || email.length > 254) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.', field: 'email' },
        { status: 400 }
      );
    }

    if (password.length < 8 || password.length > 128 || getPasswordStrengthScore(password) < 50) {
      return NextResponse.json(
        {
          error: 'Password must be at least 8 characters and include an uppercase letter, number, or symbol.',
          field: 'password',
        },
        { status: 400 }
      );
    }

    if (confirmPassword !== password) {
      return NextResponse.json(
        { error: 'Passwords do not match.', field: 'confirmPassword' },
        { status: 400 }
      );
    }

    if (!acceptTerms) {
      return NextResponse.json(
        { error: 'Please accept the Terms and Conditions to create an account.', field: 'acceptTerms' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          display_name: fullName,
        },
      },
    });

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('already registered') || msg.includes('already been registered') || msg.includes('already exists')) {
        return NextResponse.json(
          { error: 'An account with this email already exists. Please sign in instead.', field: 'email' },
          { status: 409 }
        );
      }
      if (msg.includes('password') || msg.includes('weak')) {
        return NextResponse.json(
          { error: 'Please choose a stronger password with at least 8 characters, an uppercase letter, a number, or a symbol.', field: 'password' },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: 'Could not complete registration right now. Please try again.' },
        { status: 400 }
      );
    }

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in instead.', field: 'email' },
        { status: 409 }
      );
    }

    let activeUser = data.user;
    let activeSession = data.session;

    if (!activeSession && activeUser) {
      const supaAdmin = getSupabaseAdminClient();
      await supaAdmin.auth.admin.updateUserById(activeUser.id, { email_confirm: true }).catch(() => undefined);
      const signInRes = await supabase.auth.signInWithPassword({ email, password });
      if (signInRes.data.session && signInRes.data.user) {
        activeSession = signInRes.data.session;
        activeUser = signInRes.data.user;
      }
    }

    if (!activeUser) {
      return NextResponse.json(
        { error: 'Could not create your account. Please try again.' },
        { status: 500 }
      );
    }

    const supaAdmin = getSupabaseAdminClient();
    const now = Date.now();
    const displayName = fullName || email.split('@')[0] || 'Urban Member';

    const { data: existingProfile } = await supaAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', activeUser.id)
      .maybeSingle();

    const resolvedRole = existingProfile?.role || 'CLIENT';
    if (existingProfile) {
      const { error: profileError } = await supaAdmin
        .from('profiles')
        .update({
          ...(requestsStaff ? {
            role: 'CLIENT', account_type: 'STAFF', is_super_admin: false, approval_status: 'pending',
            requested_role: requestedRole, requested_units: requestedUnits, assigned_units: [], phone_number: phoneNumber, status: 'active', disabled: false,
            approval_requested_at: new Date().toISOString(),
          } : {}),
          display_name: displayName,
          terms_accepted_at: now,
          terms_version: TERMS_VERSION,
          marketing_opt_in: marketingOptIn,
          marketing_consent: marketingOptIn,
          ...(marketingOptIn ? { marketing_consent_updated_at: now, marketing_consent_source: 'signup' } : {}),
        })
        .eq('id', activeUser.id);
      if (profileError) {
        console.error('[API_AUTH_SIGNUP] Profile setup failed.', profileError.code || 'profile_write_failed');
        return NextResponse.json({ error: 'Your account was created, but profile setup could not finish. Contact support before trying again.' }, { status: 500 });
      }
    } else {
      const { error: profileError } = await supaAdmin.from('profiles').insert({
        id: activeUser.id,
        uid: activeUser.id,
        firebase_id: activeUser.id,
        email,
        display_name: displayName,
        role: 'CLIENT',
        account_type: 'CLIENT',
        loyalty_points: 0,
        total_spent: 0,
        terms_accepted_at: now,
        terms_version: TERMS_VERSION,
        marketing_opt_in: marketingOptIn,
        marketing_consent: marketingOptIn,
        ...(marketingOptIn ? { marketing_consent_updated_at: now, marketing_consent_source: 'signup' } : {}),
        created_at_ms: now,
        ...(requestsStaff ? {
          account_type: 'STAFF', approval_status: 'pending', requested_role: requestedRole,
          requested_units: requestedUnits, assigned_units: [], phone_number: phoneNumber, approval_requested_at: new Date().toISOString(),
        } : {}),
      });
      if (profileError) {
        console.error('[API_AUTH_SIGNUP] Profile setup failed.', profileError.code || 'profile_write_failed');
        return NextResponse.json({ error: 'Your account was created, but profile setup could not finish. Contact support before trying again.' }, { status: 500 });
      }
    }

    if (requestsStaff) {
      const submittedAt = new Date(now).toISOString();
      const { error: auditError } = await supaAdmin.from('staff_account_audit').insert({
        actor_user_id: activeUser.id, target_user_id: activeUser.id, action: 'REQUESTED',
        previous_state: {}, new_state: {
          full_name: displayName, email, phone_number: phoneNumber, requested_role: requestedRole,
          requested_units: requestedUnits, approval_status: 'pending', submitted_at: submittedAt, user_id: activeUser.id,
        }, module: 'staff',
      });
      if (auditError) console.error('[API_AUTH_SIGNUP] Staff request audit could not be written.', auditError.code || 'audit_write_failed');
      try {
        await notifyPrimaryStaffRequest({ fullName: displayName, phoneNumber: phoneNumber!, email, requestedRole, requestedUnits, userId: activeUser.id, submittedAt });
      } catch {
        console.warn('[API_AUTH_SIGNUP] Staff request email notification failed; request remains visible in the approval queue.');
      }
    }

    const redirectTo = requestsStaff ? '/' : getRoleHomeRoute({ role: resolvedRole, email });

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: activeUser.id,
          email: activeUser.email || email,
          displayName,
          ...(requestsStaff ? { approvalStatus: 'pending' } : {}),
        },
        redirectTo,
        ...(requestsStaff ? { message: 'Your staff access request is pending Primary Super Admin review.' } : {}),
      },
      { status: 201 }
    );
  } catch {
    console.error('[API_AUTH_SIGNUP] Registration request failed.');
    return NextResponse.json(
      { error: 'We could not process your registration right now. Please try again.' },
      { status: 500 }
    );
  }
}
