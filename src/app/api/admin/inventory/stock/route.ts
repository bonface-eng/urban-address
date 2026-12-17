import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminCaller } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * Server-authorized inventory stock adjustment.
 *
 * The browser's Firebase identity is verified against the canonical profile
 * before the server uses its private service-role client. This avoids relying
 * on a browser Supabase JWT that may not carry the application's admin/OTP
 * claims. The service-role key is never returned to or used by the browser.
 */
export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : '';

  if (!token) return response({ error: 'Sign in again before adjusting stock.' }, 401);

  let caller;
  try {
    caller = await verifyAdminCaller(token);
  } catch {
    return response({ error: 'Your administrator session could not be verified. Sign in again.' }, 401);
  }

  if (!caller.isSuperAdmin) {
    return response({ error: 'Only an active super-administrator can adjust inventory stock.' }, 403);
  }

  let body: { productId?: unknown; delta?: unknown };
  try {
    body = await request.json();
  } catch {
    return response({ error: 'The stock adjustment request is invalid.' }, 400);
  }

  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const delta = typeof body.delta === 'number' ? body.delta : Number(body.delta);

  if (!productId || productId.length > 180 || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000000) {
    return response({ error: 'Provide a valid product and a non-zero stock adjustment.' }, 400);
  }

  try {
    const supabase = getSupabaseAdminClient();
    const { data: current, error: readError } = await supabase
      .from('inventory')
      .select('id, name, unit, stock_level')
      .eq('id', productId)
      .maybeSingle();

    if (readError) {
      console.error('[INVENTORY_STOCK_READ]', { productId, message: readError.message });
      return response({ error: 'Could not read the latest stock value. No change was made.' }, 500);
    }
    if (!current) return response({ error: 'This inventory item no longer exists.' }, 404);

    const oldStock = Number(current.stock_level ?? 0);
    const newStock = oldStock + delta;
    if (!Number.isFinite(oldStock) || !Number.isFinite(newStock) || newStock < 0) {
      return response({ error: 'Stock cannot be reduced below zero.' }, 409);
    }

    let update = supabase
      .from('inventory')
      .update({
        stock_level: newStock,
        updated_by: caller.email || caller.uid,
        updated_at_ms: Date.now(),
      })
      .eq('id', productId);

    // Optimistic concurrency: never overwrite a stock change made after the
    // value was read above. Null stock is treated as zero for calculation but
    // matched as NULL in the database predicate.
    update = current.stock_level === null
      ? update.is('stock_level', null)
      : update.eq('stock_level', current.stock_level);

    const { data: updated, error: updateError } = await update
      .select('id, name, unit, stock_level')
      .maybeSingle();

    if (updateError) {
      console.error('[INVENTORY_STOCK_UPDATE]', { productId, message: updateError.message });
      return response({ error: 'The database rejected this stock adjustment. No stock change was confirmed.' }, 500);
    }
    if (!updated) {
      return response({
        error: 'Stock changed elsewhere. Refresh the inventory and retry so no concurrent update is overwritten.',
        conflict: true,
      }, 409);
    }

    // The database stock-change trigger remains the source of truth for the
    // before/after stock audit. This secondary event adds the verified actor.
    const { error: auditError } = await supabase.from('audit_logs').insert({
      action: 'STOCK_ADJUSTMENT',
      user_id: caller.uid,
      details: `Adjusted ${current.name} (${delta > 0 ? '+' : ''}${delta}): ${oldStock} -> ${newStock}`,
      timestamp_ms: Date.now(),
      severity: 'INFO',
    });
    if (auditError) {
      console.error('[INVENTORY_STOCK_AUDIT]', { productId, message: auditError.message });
    }

    return response({
      success: true,
      item: updated,
      previousStock: oldStock,
      newStock: Number(updated.stock_level),
      auditLogged: !auditError,
    });
  } catch (error) {
    console.error('[INVENTORY_STOCK_ADJUSTMENT]', {
      message: error instanceof Error ? error.message : 'Unexpected stock adjustment failure',
    });
    return response({ error: 'Stock adjustment could not be completed. No change was confirmed.' }, 500);
  }
}
