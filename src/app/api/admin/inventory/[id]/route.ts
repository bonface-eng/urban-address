import { NextRequest, NextResponse } from 'next/server';
import { authorizeAdminRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Admin-only inventory item impact + permanent delete.
 * Authorization is verified server-side from the database role
 * (lib/admin-auth verifyAdminCaller via authorizeAdminRequest).
 * Financial history is never cascaded: orders.items / order_items /
 * commission ledger keep their name+price snapshots; inventory has no
 * inbound FKs. Every deletion is traced in admin_action_log (applied by
 * the admin_full_access migration) BEFORE the row is removed.
 */

async function countOrdersReferencing(supabase: ReturnType<typeof getSupabaseAdminClient>, productId: string) {
  const { count, error } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .contains('items', [{ productId }]);
  if (error) throw new Error(`Failed to count inventory order references: ${error.message}`);
  return count ?? 0;
}

async function countEq(supabase: ReturnType<typeof getSupabaseAdminClient>, table: string, column: string, value: string) {
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq(column, value);
  if (error) throw new Error(`Failed to count inventory references in ${table}: ${error.message}`);
  return count ?? 0;
}

async function buildImpact(supabase: ReturnType<typeof getSupabaseAdminClient>, productId: string) {
  const [orderHeaders, orderItemRows, stockChanges, ledgerEntries, priceHistory] = await Promise.all([
    countOrdersReferencing(supabase, productId),
    countEq(supabase, 'order_items', 'product_id', productId),
    countEq(supabase, 'inventory_stock_change', 'product_id', productId),
    countEq(supabase, 'carwash_commission_ledger', 'product_id', productId),
    countEq(supabase, 'price_history', 'product_id', productId),
  ]);
  return {
    orderHeaders,
    orderItemRows,
    stockChanges,
    ledgerEntries,
    priceHistory,
    totalReferences: orderHeaders + orderItemRows + stockChanges + ledgerEntries + priceHistory,
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: 'Product ID is required.' }, { status: 400 });

  try {
    const supabase = getSupabaseAdminClient();
    const { data: item, error } = await supabase
      .from('inventory')
      .select('id, name, unit, department, category, barcode, price, cost_price, stock_level, archived')
      .eq('id', id)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!item) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });

    const impact = await buildImpact(supabase, id);
    return NextResponse.json({ item, impact });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load delete impact.' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: 'Product ID is required.' }, { status: 400 });

  try {
    const body = await req.json().catch(() => null);
    const confirmName = typeof body?.confirmName === 'string' ? body.confirmName.trim() : '';
    if (!confirmName) {
      return NextResponse.json({ error: 'Confirmation is required. Type the product name or DELETE.' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const { data: item, error: fetchError } = await supabase
      .from('inventory')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
    if (!item) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });

    const nameMatches = confirmName.toLowerCase() === String(item.name || '').trim().toLowerCase();
    if (!nameMatches && confirmName !== 'DELETE') {
      return NextResponse.json(
        { error: 'Confirmation does not match. Type the product name exactly, or DELETE.' },
        { status: 400 },
      );
    }

    const impact = await buildImpact(supabase, id);

    // Trace first (fail closed): if the audit log table is unavailable the
    // migration has not been applied and deletion must not proceed.
    const { error: logError } = await supabase.from('admin_action_log').insert({
      actor_id: caller.uid,
      actor_email: caller.email,
      action: 'INVENTORY_DELETE',
      target_type: 'inventory',
      target_id: id,
      snapshot: { row: item, impact, actor_role: caller.role },
    });
    if (logError) {
      return NextResponse.json(
        { error: 'Admin action log unavailable. Apply the admin_full_access migration before deleting products.' },
        { status: 503 },
      );
    }

    const { error: deleteError } = await supabase.from('inventory').delete().eq('id', id);
    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    return NextResponse.json({ deleted: true, item: { id: item.id, name: item.name }, impact });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete product.' },
      { status: 500 },
    );
  }
}
