import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase/server';
import { getRoleHomeRoute } from '@/lib/role-routing';
import { notifyPrimaryStaffRequest } from '@/lib/staff-notifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TERMS_VERSION = '2024-08';

function accountExistsResponse() {
  return NextResponse.json({
    error: 'An account with this email already exists. Sign in to continue or reset your password if you cannot access it.',
    field: 'email',
    code: 'ACCOUNT_EXISTS',
    signInUrl: '/login',
    recoveryUrl: '/forgot-password',
  }, { status: 409 });
}

function isDuplicateAuthError(error: { code?: string; message?: string }) {
  const code = String(error.code || '').toLowerCase();
  const message = String(error.message || '').toLowerCase();
  return code.includes('already') || code === 'email_exists' || code === 'user_already_exists' ||
    message.includes('already registered') || message.includes('already been registered') || message.includes('already exists');
}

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

async function handleExistingStaffRequest(input: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  email: string;
  password: string;
  fullName: string;
  phoneNumber: string;
  requestedRole: string;
  requestedUnits: string[];
}) {
  const { supabase, email, password, fullName, phoneNumber, requestedRole, requestedUnits } = input;
  const { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
  if (signInError || !signIn.user) return accountExistsResponse();

  const existingUser = signIn.user;
  const supaAdmin = getSupabaseAdminClient();
  const { data: existingProfile, error: profileLookupError } = await supaAdmin
    .from('profiles')
    .select('id, email, display_name, role, account_type, approval_status, assigned_units, phone_number, disabled, status')
    .eq('id', existingUser.id)
    .maybeSingle();
  if (profileLookupError) {
    console.error('[API_AUTH_SIGNUP] Existing account lookup failed.', profileLookupError.code || 'profile_lookup_failed');
    return NextResponse.json({ error: 'We could not safely load your existing account. Please sign in and request staff access from your account.', signInUrl: '/login' }, { status: 503 });
  }

  const approvalStatus = String(existingProfile?.approval_status || '').toLowerCase();
  const accountType = String(existingProfile?.account_type || '').toUpperCase();
  const isDisabled = existingProfile?.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(String(existingProfile?.status || '').toLowerCase());
  if (isDisabled) {
    await supabase.auth.signOut().catch(() => undefined);
    return NextResponse.json({ error: 'This account is currently unavailable. Please contact support.' }, { status: 403 });
  }

  const displayName = String(existingProfile?.display_name || fullName);
  if (accountType === 'STAFF' && approvalStatus === 'pending') {
    return NextResponse.json({
      ok: true,
      user: { id: existingUser.id, email: existingUser.email || email, displayName },
      approvalStatus: 'pending', redirectTo: '/',
      message: 'Your staff access request is already awaiting Primary Super Admin review.',
    });
  }

  if (accountType === 'STAFF' && ['approved', 'legacy'].includes(approvalStatus)) {
    const role = String(existingProfile?.role || 'CLIENT').toUpperCase();
    return NextResponse.json({
      ok: true,
      user: { id: existingUser.id, email: existingUser.email || email, displayName },
      redirectTo: getRoleHomeRoute({ role, email, assignedUnits: existingProfile?.assigned_units || undefined }),
      message: 'This account already has approved staff access.',
    });
  }

  if (!existingProfile) {
    const { error: insertError } = await supaAdmin.from('profiles').insert({
      id: existingUser.id, uid: existingUser.id, firebase_id: existingUser.id,
      email: existingUser.email || email, display_name: fullName, role: 'CLIENT',
      account_type: 'CLIENT', loyalty_points: 0, total_spent: 0, status: 'active', disabled: false,
    });
    if (insertError && insertError.code !== '23505') {
      console.error('[API_AUTH_SIGNUP] Existing account profile repair failed.', insertError.code || 'profile_write_failed');
      return NextResponse.json({ error: 'We could not prepare your existing account for a staff request. Please try again later.' }, { status: 503 });
    }
  }

  if (phoneNumber) {
    const { error: phoneError } = await supaAdmin.from('profiles').update({ phone_number: phoneNumber }).eq('id', existingUser.id);
    if (phoneError) {
      console.error('[API_AUTH_SIGNUP] Staff request phone could not be saved.', phoneError.code || 'phone_write_failed');
      return NextResponse.json({ error: 'We could not save the staff application details. Please try again.' }, { status: 503 });
    }
  }

  const { data: requestResult, error: requestError } = await supabase.rpc('request_staff_access', {
    requested_role: requestedRole,
    requested_units: requestedUnits,
  });
  if (requestError || !requestResult?.ok) {
    const { data: refreshedProfile } = await supaAdmin.from('profiles')
      .select('account_type, approval_status, display_name')
      .eq('id', existingUser.id).maybeSingle();
    if (String(refreshedProfile?.account_type || '').toUpperCase() === 'STAFF' && String(refreshedProfile?.approval_status || '').toLowerCase() === 'pending') {
      return NextResponse.json({
        ok: true,
        user: { id: existingUser.id, email: existingUser.email || email, displayName: refreshedProfile?.display_name || displayName },
        approvalStatus: 'pending', redirectTo: '/',
        message: 'Your staff access request is already awaiting Primary Super Admin review.',
      });
    }
    console.error('[API_AUTH_SIGNUP] Existing customer staff request failed.', requestError?.code || 'staff_request_failed');
    return NextResponse.json({ error: 'We could not submit a staff access request for this account. Please contact support.' }, { status: 503 });
  }

  const submittedAt = new Date().toISOString();
  try {
    await notifyPrimaryStaffRequest({
      fullName: displayName, phoneNumber, email: existingUser.email || email,
      requestedRole, requestedUnits, userId: existingUser.id, submittedAt,
    });
  } catch {
    console.warn('[API_AUTH_SIGNUP] Existing customer staff request email notification failed; request remains visible in the approval queue.');
  }
  return NextResponse.json({
    ok: true,
    user: { id: existingUser.id, email: existingUser.email || email, displayName },
    approvalStatus: 'pending', redirectTo: '/',
    message: 'Your existing customer account now has a pending staff access request. Your customer history has been preserved.',
  });
}

export async function POST(request: NextRequest) {
  let stage = 'parse_request';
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
    stage = 'auth_signup';
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          display_name: fullName,
          ...(requestsStaff ? {
            registration_type: 'staff_access_request',
            requested_role: requestedRole,
            requested_units: requestedUnits,
            phone_number: phoneNumber,
          } : {}),
        },
      },
    });

    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (isDuplicateAuthError(error)) {
        if (!requestsStaff) return accountExistsResponse();
        stage = 'existing_account_upgrade';
        return handleExistingStaffRequest({ supabase, email, password, fullName, phoneNumber: phoneNumber!, requestedRole, requestedUnits });
      }
      if (msg.includes('database error') || String(error.code || '').toLowerCase().includes('database')) {
        console.error('[API_AUTH_SIGNUP] Supabase signup trigger or database operation failed.', error.code || 'database_error');
        return NextResponse.json({ error: 'We could not safely create your account right now. Please try again later.' }, { status: 503 });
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
      if (!requestsStaff) return accountExistsResponse();
      stage = 'existing_account_upgrade';
      return handleExistingStaffRequest({ supabase, email, password, fullName, phoneNumber: phoneNumber!, requestedRole, requestedUnits });
    }

    let activeUser = data.user;
    let activeSession = data.session;

    if (!activeSession && activeUser) {
      const signInRes = await supabase.auth.signInWithPassword({ email, password });
      if (signInRes.data.session && signInRes.data.user) {
        activeSession = signInRes.data.session;
        activeUser = signInRes.data.user;
      } else if (signInRes.error) {
        console.warn('[API_AUTH_SIGNUP] No authenticated session was issued after signup.', signInRes.error.code || 'session_unavailable');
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

    stage = 'profile_lookup';
    const { data: existingProfile, error: profileLookupError } = await supaAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', activeUser.id)
      .maybeSingle();

    if (profileLookupError) {
      console.error('[API_AUTH_SIGNUP] Profile lookup failed.', profileLookupError.code || 'profile_lookup_failed');
      return NextResponse.json({ error: 'We could not finish setting up your account. Please sign in or contact support.' }, { status: 503 });
    }

    const resolvedRole = existingProfile?.role || 'CLIENT';
    stage = existingProfile ? 'profile_update' : 'profile_insert';
    // Derive assigned_units from requested_units based on role for proper workspace access
    let assignedUnits: string[] = [];
    if (existingProfile) {
      if (requestsStaff) {
        const role = requestedRole;
        const allowedUnits = ['LOUNGE', 'STORE', 'CARWASH'];
        const unitMap: Record<string, string[]> = {
          CASHIER: requestedUnits.filter((u: string) => allowedUnits.includes(u)),
          MANAGER: requestedUnits.filter((u: string) => allowedUnits.includes(u)),
          SUPERVISOR: requestedUnits.filter((u: string) => allowedUnits.includes(u)),
          STOREKEEPER: requestedUnits.filter((u: string) => u === 'STORE'),
          ATTENDANT: requestedUnits.filter((u: string) => u === 'CARWASH'),
          KITCHEN: requestedUnits.filter((u: string) => u === 'LOUNGE'),
        };
        assignedUnits = unitMap[role] || [];
      }
      const { error: profileError } = await supaAdmin
        .from('profiles')
        .update({
          ...(requestsStaff ? {
            role: 'CLIENT', account_type: 'STAFF', is_super_admin: false, approval_status: 'pending',
            requested_role: requestedRole, requested_units: requestedUnits, assigned_units: assignedUnits, phone_number: phoneNumber, status: 'active', disabled: false,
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
          requested_units: requestedUnits, assigned_units: assignedUnits, phone_number: phoneNumber, approval_requested_at: new Date().toISOString(),
        } : {}),
      });
      if (profileError) {
        console.error('[API_AUTH_SIGNUP] Profile setup failed.', profileError.code || 'profile_write_failed');
        return NextResponse.json({ error: 'Your account was created, but profile setup could not finish. Contact support before trying again.' }, { status: 500 });
      }
    }

    if (requestsStaff) {
      const submittedAt = new Date(now).toISOString();
      try {
        await notifyPrimaryStaffRequest({ fullName: displayName, phoneNumber: phoneNumber!, email, requestedRole, requestedUnits, userId: activeUser.id, submittedAt });
      } catch {
        console.warn('[API_AUTH_SIGNUP] Staff request email notification failed; request remains visible in the approval queue.');
      }
    }

    if (!activeSession) {
      return NextResponse.json({
        error: 'Your account was created, but an authenticated session could not be started. Try signing in or contact support.',
        code: 'AUTH_SESSION_UNAVAILABLE',
        signInUrl: '/login',
      }, { status: 503 });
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
  } catch (error) {
    const errorCode = error && typeof error === 'object' && 'code' in error ? String(error.code || 'unknown') : 'unknown';
    console.error('[API_AUTH_SIGNUP] Registration request failed.', { stage, errorCode });
    return NextResponse.json(
      { error: 'We could not process your registration right now. Please try again later.' },
      { status: ['auth_signup', 'existing_account_upgrade', 'profile_lookup', 'profile_update', 'profile_insert'].includes(stage) ? 503 : 500 }
    );
  }
}
