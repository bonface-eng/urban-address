import { NextRequest, NextResponse } from 'next/server';
import { authorizeFeatureRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Record an attendant commission payout through one database transaction.
 * The database serializes payouts per attendant, nets posted reversals, checks
 * the available balance, enforces idempotency, and appends the receipt atomically.
 */
export async function POST(req: NextRequest) {
  const caller = await authorizeFeatureRequest(req, 'carwash.commission_payouts', 'manage');
  if (!caller) {
    return NextResponse.json({ error: 'Commission payout access required.' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const attendantId = String(body?.attendantId || '').trim();
    const attendantName = String(body?.attendantName || '').trim().slice(0, 160);
    const amount = Number(body?.amount);
    const paymentMethod = String(body?.paymentMethod || 'Cash').trim().slice(0, 40) || 'Cash';
    const reference = String(body?.reference || '').trim().slice(0, 120);
    const reason = String(body?.reason || '').trim().slice(0, 500);
    const idempotencyKey = String(body?.idempotencyKey || '').trim().slice(0, 120);
    const periodLabel = String(body?.periodLabel || 'ALL TIME').trim().slice(0, 80);

    if (!attendantId) {
      return NextResponse.json({ error: 'attendantId is required.' }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'A positive payout amount is required.' }, { status: 400 });
    }
    if (Math.round(amount * 100) / 100 !== amount) {
      return NextResponse.json({ error: 'Payout amounts may have no more than two decimal places.' }, { status: 400 });
    }
    if (!idempotencyKey) {
      return NextResponse.json({ error: 'idempotencyKey is required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.rpc('record_carwash_commission_payout', {
      p_attendant_id: attendantId,
      p_attendant_name: attendantName,
      p_amount: amount,
      p_payment_method: paymentMethod,
      p_reference: reference,
      p_reason: reason,
      p_period: periodLabel || 'ALL TIME',
      p_idempotency_key: idempotencyKey,
      p_actor_id: caller.uid,
      p_actor_email: caller.email || '',
      p_actor_role: caller.role || 'STAFF',
    });

    if (error) {
      const message = String(error.message || 'Unable to record commission payout.');
      if (message.includes('PAYOUT_EXCEEDS_BALANCE')) {
        const available = error.details?.match?.(/KES ([0-9,.]+)/)?.[1];
        return NextResponse.json({
          error: available
            ? `Payout exceeds outstanding balance (KES ${available} available).`
            : 'Payout exceeds the attendant’s outstanding commission balance.',
        }, { status: 400 });
      }
      if (message.includes('IDEMPOTENCY_KEY_REQUIRED')) {
        return NextResponse.json({ error: 'idempotencyKey is required.' }, { status: 400 });
      }
      return NextResponse.json(
        { error: `Unable to record payout safely: ${message}` },
        { status: 503 },
      );
    }

    const result = data as {
      recorded?: boolean;
      duplicate?: boolean;
      receipt?: Record<string, unknown>;
      createdAt?: string;
    } | null;

    if (!result?.recorded || !result.receipt) {
      return NextResponse.json({ error: 'The payout transaction was not confirmed by the database.' }, { status: 503 });
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record payout.' },
      { status: 500 },
    );
  }
}
