import { NextRequest, NextResponse } from 'next/server';
import { authorizeFeatureRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Complete payout history, sourced from append-only commission payout receipts. */
export async function GET(req: NextRequest) {
  const payoutCaller = await authorizeFeatureRequest(req, 'carwash.commission_payouts', 'view');
  const commissionCaller = payoutCaller
    ? null
    : await authorizeFeatureRequest(req, 'carwash.commissions', 'view');
  const caller = payoutCaller || commissionCaller;
  if (!caller) {
    return NextResponse.json({ error: 'Commission history access required.' }, { status: 403 });
  }
  // Attendants may view their own paid receipts only. Car Wash POS and
  // management users with commission visibility can reconcile all attendants.

  try {
    const supabase = getSupabaseAdminClient();
    const allRows: any[] = [];
    const pageSize = 1000;

    // Supabase/PostgREST caps each response page. Continue until the full
    // append-only history has been read so older receipts remain reprintable.
    for (let offset = 0; ; offset += pageSize) {
      let payoutQuery = supabase
        .from('admin_action_log')
        .select('id, actor_id, actor_email, target_id, snapshot, created_at')
        .eq('action', 'COMMISSION_MARK_PAID');
      if (!payoutCaller && String(caller.role || '').toUpperCase() === 'ATTENDANT') {
        payoutQuery = payoutQuery.eq('target_id', caller.uid);
      }
      const { data, error } = await payoutQuery
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (error) {
        return NextResponse.json(
          { error: 'Unable to load the complete commission payout history.' },
          { status: 503 },
        );
      }

      const rows = data || [];
      allRows.push(...rows);
      if (rows.length < pageSize) break;
    }

    const payouts = allRows.map((row: any) => ({
      id: row.id,
      attendantId: String(row.snapshot?.attendant_id || row.target_id || ''),
      attendantName: String(row.snapshot?.attendant_name || ''),
      amount: Number(row.snapshot?.amount) || 0,
      period: String(row.snapshot?.period || ''),
      actorRole: String(row.snapshot?.actor_role || ''),
      actorEmail: String(row.snapshot?.actor_email || row.actor_email || ''),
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
