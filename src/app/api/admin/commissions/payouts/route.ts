import { NextRequest, NextResponse } from 'next/server';
import { authorizeFeatureRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Payouts recorded via COMMISSION_MARK_PAID log entries (paid vs unpaid). */
export async function GET(req: NextRequest) {
  const caller = await authorizeFeatureRequest(req, 'carwash.commission_payouts', 'view');
  if (!caller) {
    return NextResponse.json({ error: 'Commission payout access required.' }, { status: 403 });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('admin_action_log')
      .select('id, actor_id, snapshot, created_at')
      .eq('action', 'COMMISSION_MARK_PAID')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      return NextResponse.json(
        { error: 'Admin action log unavailable. Apply the feature access migration first.' },
        { status: 503 },
      );
    }
    const payouts = (data || []).map((row: any) => ({
      id: row.id,
      attendantId: String(row.snapshot?.attendant_id || row.target_id || ''),
      attendantName: String(row.snapshot?.attendant_name || ''),
      amount: Number(row.snapshot?.amount) || 0,
      period: String(row.snapshot?.period || ''),
      actorRole: String(row.snapshot?.actor_role || ''),
      actorEmail: String(row.snapshot?.actor_email || ''),
      createdAt: row.created_at,
      receiptNo: String(row.snapshot?.receipt_no || ''),
      paymentMethod: String(row.snapshot?.payment_method || ''),
      reference: String(row.snapshot?.reference || ''),
      earnedTotal: Number(row.snapshot?.earned_total) || 0,
      previouslyPaid: Number(row.snapshot?.previously_paid) || 0,
      outstandingBefore: Number(row.snapshot?.outstanding_before) || 0,
      outstandingAfter: Number(row.snapshot?.outstanding_after) || 0,
    }));
    return NextResponse.json({ payouts });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load payouts.' },
      { status: 500 },
    );
  }
}
