import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SUPABASE_URL, SUPABASE_ANON_KEY, isSupabaseConfigured } from './config';
import { getRoleHomeRoute } from '@/lib/role-routing';

/** Staff / authenticated-only areas. Role checks happen in the app shell, RLS and API routes. */
const PROTECTED_PREFIXES = [
  '/dashboard',
  '/admin',
  '/inventory',
  '/finance',
  '/employees',
  '/reports',
  '/settings',
  '/sales-history',
  '/suppliers',
  '/customers',
  '/attendants',
  '/kds',
  '/store',
  '/lounge',
  '/carwash',
  '/staff',
  '/setup-profile',
  '/client/orders',
  '/client/profile',
  '/client/payment',
  '/client/success',
];

const AUTH_ROUTES = ['/login', '/signup', '/staff/login'];

function isProtected(pathname: string): boolean {
  if (pathname === '/staff/login') return false;
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

function isAuthRoute(pathname: string): boolean {
  return AUTH_ROUTES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

/**
 * Refreshes the Supabase Auth session cookie on every request, redirects
 * signed-out visitors away from protected routes, and redirects signed-in
 * users away from /login and /signup.
 */
export async function updateSupabaseSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  if (!isSupabaseConfigured()) {
    return supabaseResponse;
  }

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // getUser() validates the JWT with Supabase Auth and refreshes it if needed.
  const {
    data: { user },
  } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));

  const { pathname } = request.nextUrl;
  let protectedProfile: { role?: string; is_super_admin?: boolean; assigned_units?: string[]; account_type?: string; approval_status?: string; disabled?: boolean; status?: string } | null = null;
  if (!user && isProtected(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('next', pathname);
    const redirect = NextResponse.redirect(url);
    // Preserve any refreshed/cleared auth cookies.
    supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  if (user && isProtected(pathname)) {
    const isBanned = user.banned_until && new Date(user.banned_until) > new Date();
    if (isBanned) {
      await supabase.auth.signOut().catch(() => undefined);
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.search = '?error=suspended';
      const redirect = NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }

    const { data: profileRow } = await supabase.from('profiles')
      .select('role, is_super_admin, assigned_units, account_type, approval_status, disabled, status')
      .eq('id', user.id).maybeSingle();
    protectedProfile = profileRow;
    const approval = String(profileRow?.approval_status || 'legacy').toLowerCase();
    const accountDisabled = profileRow?.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(String(profileRow?.status || ''));
    const staffNotApproved = String(profileRow?.account_type || '').toUpperCase() === 'STAFF' && !['approved', 'legacy'].includes(approval);
    if (accountDisabled || staffNotApproved) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.search = '';
      url.searchParams.set('error', staffNotApproved ? 'pending-approval' : 'suspended');
      const redirect = NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }

  if (user && isAuthRoute(pathname)) {
    const isBanned = user.banned_until && new Date(user.banned_until) > new Date();
    if (!isBanned) {
      const { data: authProfileRow } = await supabase
        .from('profiles')
        .select('role, is_super_admin, assigned_units, account_type, approval_status, disabled, status')
        .eq('id', user.id)
        .maybeSingle();
      const profileRow = authProfileRow || protectedProfile;
      const approval = String(profileRow?.approval_status || 'legacy').toLowerCase();
      const blockedStaff = String(profileRow?.account_type || '').toUpperCase() === 'STAFF' && !['approved', 'legacy'].includes(approval);
      if (profileRow?.disabled === true || ['suspended', 'deactivated', 'deleted'].includes(String(profileRow?.status || '')) || blockedStaff) {
        return supabaseResponse;
      }

      const targetPath = getRoleHomeRoute({
        role: profileRow?.role,
        email: user.email,
        isSuperAdmin: profileRow?.is_super_admin === true,
        assignedUnits: Array.isArray(profileRow?.assigned_units) ? profileRow.assigned_units : undefined,
      });

      const url = request.nextUrl.clone();
      url.pathname = targetPath;
      url.search = '';
      const redirect = NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }

  return supabaseResponse;
}
