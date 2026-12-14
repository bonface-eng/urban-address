import { NextRequest, NextResponse } from 'next/server';
import { authorizeAdminRequest, authorizeFeatureRequest } from '@/lib/admin-auth';
import {
  mapCarWashServiceToRow,
  mapRowToCarWashService,
  validateCarWashServiceInput,
} from '@/lib/carwash-services';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Service ID is required.' }, { status: 400 });
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    // Commission-rate-only update: requires carwash.commission_rates manage
    // (admin/manager always; car-wash cashier by default), a reason, and is
    // traced in admin_action_log before the change is applied.
    const rateKeys = Object.keys(body);
    const isRateOnly = rateKeys.length > 0 &&
      rateKeys.every((k) => ['commission', 'commissionNightShift', 'commissionReason'].includes(k)) &&
      (body.commission !== undefined || body.commissionNightShift !== undefined);
    if (isRateOnly) {
      const featureCaller = await authorizeFeatureRequest(req, 'carwash.commission_rates', 'manage');
      if (!featureCaller) {
        return NextResponse.json({ error: 'Commission rate access required.' }, { status: 403 });
      }
      const reason = String(body.commissionReason || '').trim();
      if (!reason) {
        return NextResponse.json({ error: 'A reason is required for commission rate changes.' }, { status: 400 });
      }
      const newCommission = body.commission !== undefined ? Number(body.commission) : undefined;
      const newNight = body.commissionNightShift !== undefined ? Number(body.commissionNightShift) : undefined;
      if ((newCommission !== undefined && (!Number.isFinite(newCommission) || newCommission < 0 || newCommission > 100)) ||
          (newNight !== undefined && (!Number.isFinite(newNight) || newNight < 0 || newNight > 100))) {
        return NextResponse.json({ error: 'Commission rates must be between 0 and 100.' }, { status: 400 });
      }
      const supabaseForRate = getSupabaseAdminClient();
      const { data: existing, error: fetchError } = await supabaseForRate
        .from('carwash_services').select('*').eq('id', id).maybeSingle();
      if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
      if (!existing) return NextResponse.json({ error: 'Service not found.' }, { status: 404 });
      const { error: logError } = await supabaseForRate.from('admin_action_log').insert({
        actor_id: featureCaller.uid,
        actor_email: featureCaller.email,
        action: 'COMMISSION_RATE_CHANGE',
        target_type: 'carwash_service',
        target_id: id,
        snapshot: {
          actor_role: featureCaller.role,
          reason,
          old_commission: existing.commission,
          new_commission: newCommission ?? existing.commission,
          old_night_shift: existing.commission_night_shift,
          new_night_shift: newNight ?? existing.commission_night_shift,
        },
      });
      if (logError) {
        return NextResponse.json(
          { error: 'Admin action log unavailable. Apply the feature access migration before changing rates.' },
          { status: 503 },
        );
      }
      const rateUpdates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (newCommission !== undefined) rateUpdates.commission = newCommission;
      if (newNight !== undefined) rateUpdates.commission_night_shift = newNight;
      const { data: updated, error: updateError } = await supabaseForRate
        .from('carwash_services').update(rateUpdates).eq('id', id).select('*').single();
      if (updateError) return NextResponse.json({ error: updateError.message }, { status: 400 });
      return NextResponse.json({ service: mapRowToCarWashService(updated), rateChanged: true });
    }

    const caller = await authorizeAdminRequest(req, { allowManagers: true });
    if (!caller) {
      return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
    }

    const supabase = getSupabaseAdminClient();

    // Allow quick active/inactive toggle or sortOrder update without full payload
    if (
      Object.keys(body).every((k) => k === 'isActive' || k === 'sortOrder') &&
      (typeof body.isActive === 'boolean' || Number.isFinite(Number(body.sortOrder)))
    ) {
      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (typeof body.isActive === 'boolean') updates.is_active = body.isActive;
      if (Number.isFinite(Number(body.sortOrder))) updates.sort_order = Number(body.sortOrder);

      const { data, error } = await supabase
        .from('carwash_services')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ service: mapRowToCarWashService(data) });
    }

    const validation = validateCarWashServiceInput({ ...body, id });
    if (!validation.valid || !validation.normalized) {
      return NextResponse.json(
        { error: validation.errors[0] || 'Validation failed.', errors: validation.errors },
        { status: 400 }
      );
    }

    const row = mapCarWashServiceToRow({ ...validation.normalized, id });
    const { data, error } = await supabase
      .from('carwash_services')
      .update(row)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ service: mapRowToCarWashService(data) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update service.' },
      { status: 500 }
    );
  }
}

async function serviceImpact(supabase: ReturnType<typeof getSupabaseAdminClient>, id: string) {
  const [ordersRes, ledgerRes] = await Promise.all([
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('type', 'CARWASH').contains('items', [{ productId: id }]),
    supabase.from('carwash_commission_ledger').select('id', { count: 'exact', head: true }).eq('product_id', id),
  ]);
  return {
    orderHeaders: ordersRes.error ? 0 : (ordersRes.count ?? 0),
    ledgerEntries: ledgerRes.error ? 0 : (ledgerRes.count ?? 0),
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: 'Service ID is required.' }, { status: 400 });
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from('carwash_services').select('*').eq('id', id).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: 'Service not found.' }, { status: 404 });
    const impact = await serviceImpact(supabase, id);
    return NextResponse.json({ service: mapRowToCarWashService(data), impact });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load service impact.' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Service ID is required.' }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdminClient();
    const body = await req.json().catch(() => null);
    const confirmName = typeof body?.confirmName === 'string' ? body.confirmName.trim() : '';

    // Permanent-delete flow (typed confirmation): hard delete even when the
    // service appears in past sales — orders.items and the commission
    // ledger keep name/price snapshots, and the deletion is traced first.
    if (confirmName) {
      const { data: serviceRow, error: fetchError } = await supabase
        .from('carwash_services').select('*').eq('id', id).maybeSingle();
      if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
      if (!serviceRow) return NextResponse.json({ error: 'Service not found.' }, { status: 404 });
      const nameMatches = confirmName.toLowerCase() === String(serviceRow.name || '').trim().toLowerCase();
      if (!nameMatches && confirmName !== 'DELETE') {
        return NextResponse.json(
          { error: 'Confirmation does not match. Type the service name exactly, or DELETE.' },
          { status: 400 },
        );
      }
      const impact = await serviceImpact(supabase, id);
      const { error: logError } = await supabase.from('admin_action_log').insert({
        actor_id: caller.uid,
        actor_email: caller.email,
        action: 'SERVICE_DELETE',
        target_type: 'carwash_service',
        target_id: id,
        snapshot: { row: serviceRow, impact, actor_role: caller.role },
      });
      if (logError) {
        return NextResponse.json(
          { error: 'Admin action log unavailable. Apply the admin_full_access migration before deleting services.' },
          { status: 503 },
        );
      }
      const { error } = await supabase.from('carwash_services').delete().eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ deleted: true, permanent: true, impact });
    }

    // Check if this service appears in any past sales (orders.items JSONB)
    const { data: matchingOrders, error: orderCheckError } = await supabase
      .from('orders')
      .select('id')
      .eq('type', 'CARWASH')
      .contains('items', [{ productId: id }])
      .limit(1);

    if (!orderCheckError && Array.isArray(matchingOrders) && matchingOrders.length > 0) {
      const { data: deactivated, error: deactivateError } = await supabase
        .from('carwash_services')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single();

      if (deactivateError) {
        return NextResponse.json({ error: deactivateError.message }, { status: 400 });
      }

      return NextResponse.json({
        deactivated: true,
        service: mapRowToCarWashService(deactivated),
        message: 'Service appears in past sales and was deactivated instead of deleted.',
      });
    }

    const { error } = await supabase
      .from('carwash_services')
      .delete()
      .eq('id', id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete service.' },
      { status: 500 }
    );
  }
}
