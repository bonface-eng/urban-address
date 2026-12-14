import { NextRequest, NextResponse } from 'next/server';
import { authorizeFeatureRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Mark an attendant's earned commissions as paid/settled.
 * Requires carwash.commission_payouts = manage (admin/manager always;
 * car-wash cashier by default). Recorded in admin_action_log with the
 * actor id AND actor role; the commission ledger itself is never mutated.
 */
export async function POST(req: NextRequest) {
  const caller = await authorizeFeatureRequest(req, 'carwash.commission_payouts', 'manage');
  if (!caller) {
    return NextResponse.json({ error: 'Commission payout access required.' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const attendantId = String(body?.attendantId || '').trim();
    const amount = Number(body?.amount);
    if (!attendantId) return NextResponse.json({ error: 'attendantId is required.' }, { status: 400 });
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'A positive payout amount is required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from('admin_action_log').insert({
      actor_id: caller.uid,
      actor_email: caller.email,
      action: 'COMMISSION_MARK_PAID',
      target_type: 'attendant',
      target_id: attendantId,
      snapshot: {
        actor_role: caller.role,
        attendant_id: attendantId,
        attendant_name: String(body?.attendantName || ''),
        amount,
        period: String(body?.periodLabel || ''),
        reason: String(body?.reason || ''),
      },
    });
    if (error) {
      return NextResponse.json(
        { error: 'Admin action log unavailable. Apply the feature access migration before recording payouts.' },
        { status: 503 },
      );
    }
    return NextResponse.json({ recorded: true, attendantId, amount });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record payout.' },
      { status: 500 },
    );
  }
}
