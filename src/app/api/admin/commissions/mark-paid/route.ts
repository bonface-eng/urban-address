import { NextRequest, NextResponse } from 'next/server';
import { authorizeFeatureRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { sumMoney } from '@/lib/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Record an attendant commission payout.
 * - Requires carwash.commission_payouts=manage (DB-verified; car wash cashier by default).
 * - Validates amount against outstanding (earned posted ledger - recorded payouts).
 * - Idempotent via client-supplied idempotencyKey (rejects duplicates).
 * - Records payout in admin_action_log (append-only). Commission ledger is never mutated.
 */
export async function POST(req: NextRequest) {
  const caller = await authorizeFeatureRequest(req, 'carwash.commission_payouts', 'manage');
  if (!caller) {
    return NextResponse.json({ error: 'Commission payout access required.' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const attendantId = String(body?.attendantId || '').trim();
    const attendantName = String(body?.attendantName || '').trim();
    const amount = Number(body?.amount);
    const paymentMethod = String(body?.paymentMethod || 'Cash').trim() || 'Cash';
    const reference = String(body?.reference || '').trim();
    const reason = String(body?.reason || '').trim();
    const idempotencyKey = String(body?.idempotencyKey || '').trim();
    if (!attendantId) return NextResponse.json({ error: 'attendantId is required.' }, { status: 400 });
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'A positive payout amount is required.' }, { status: 400 });
    }
    if (!idempotencyKey) {
      return NextResponse.json({ error: 'idempotencyKey is required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();

    // Duplicate/idempotency guard.
    const { data: existing } = await supabase
      .from('admin_action_log')
      .select('id, snapshot, created_at')
      .eq('action', 'COMMISSION_MARK_PAID')
      .eq('target_id', attendantId)
      .limit(500);
    const dup = (existing || []).find((r: any) => String(r.snapshot?.idempotency_key || '') === idempotencyKey);
    if (dup) {
      return NextResponse.json({ recorded: true, duplicate: true, receipt: dup.snapshot, createdAt: dup.created_at });
    }

    // Compute outstanding from authoritative posted ledger minus recorded payouts.
    const { data: ledgerRows, error: ledgerError } = await supabase
      .from('carwash_commission_ledger')
      .select('commission_amount, status')
      .eq('attendant_id', attendantId);
    if (ledgerError) {
      return NextResponse.json({ error: `Unable to verify commission balance: ${ledgerError.message}` }, { status: 500 });
    }
    const earned = sumMoney((ledgerRows || []).filter((r: any) => String(r.status || '').toUpperCase() === 'POSTED').map((r: any) => Number(r.commission_amount) || 0));
    const alreadyPaid = sumMoney((existing || []).map((r: any) => Number(r.snapshot?.amount) || 0));
    const outstanding = sumMoney([earned, -alreadyPaid]);
    if (amount > outstanding + 0.0001) {
      return NextResponse.json({ error: `Payout exceeds outstanding balance (KES ${outstanding.toFixed(2)} available).`, outstanding }, { status: 400 });
    }

    const receiptNo = `CWP-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const snapshot = {
      actor_role: caller.role,
      actor_email: caller.email || '',
      attendant_id: attendantId,
      attendant_name: attendantName,
      amount,
      payment_method: paymentMethod,
      reference,
      reason,
      idempotency_key: idempotencyKey,
      receipt_no: receiptNo,
      earned_total: earned,
      previously_paid: alreadyPaid,
      outstanding_before: outstanding,
      outstanding_after: sumMoney([outstanding, -amount]),
      period: String(body?.periodLabel || ''),
      processed_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('admin_action_log').insert({
      actor_id: caller.uid,
      actor_email: caller.email,
      action: 'COMMISSION_MARK_PAID',
      target_type: 'attendant',
      target_id: attendantId,
      snapshot,
    });
    if (error) {
      // Race/idempotency safety: if unique conflict isn't available, re-check.
      const { data: after } = await supabase.from('admin_action_log').select('id, snapshot, created_at').eq('action', 'COMMISSION_MARK_PAID').eq('target_id', attendantId).limit(500);
      const dup2 = (after || []).find((r: any) => String(r.snapshot?.idempotency_key || '') === idempotencyKey);
      if (dup2) return NextResponse.json({ recorded: true, duplicate: true, receipt: dup2.snapshot, createdAt: dup2.created_at });
      return NextResponse.json(
        { error: 'Admin action log unavailable. Apply the required migration before recording payouts.' },
        { status: 503 },
      );
    }
    return NextResponse.json({ recorded: true, receipt: snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record payout.' },
      { status: 500 },
    );
  }
}
