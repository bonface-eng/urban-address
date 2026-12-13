import { NextRequest, NextResponse } from 'next/server';
import { authorizeAdminRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Admin Activity Log (read-only). Authorization is verified server-side
 * from the database role. Filters: ?action=INVENTORY_DELETE&actor=<id>&from=<ISO>&to=<ISO>
 */
export async function GET(req: NextRequest) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }

  try {
    const params = req.nextUrl.searchParams;
    const action = params.get('action')?.trim();
    const actor = params.get('actor')?.trim();
    const from = params.get('from')?.trim();
    const to = params.get('to')?.trim();

    let query = getSupabaseAdminClient()
      .from('admin_action_log')
      .select('id, actor_id, actor_email, action, target_type, target_id, snapshot, created_at')
      .order('created_at', { ascending: false })
      .limit(200);

    if (action) query = query.eq('action', action);
    if (actor) query = query.eq('actor_id', actor);
    if (from) query = query.gte('created_at', from);
    if (to) query = query.lte('created_at', to);

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { error: 'Admin action log unavailable. Apply the admin_full_access migration first.' },
        { status: 503 },
      );
    }

    return NextResponse.json({ entries: data || [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load admin activity log.' },
      { status: 500 },
    );
  }
}
