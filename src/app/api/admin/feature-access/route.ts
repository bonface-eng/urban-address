import { NextRequest, NextResponse } from 'next/server';
import { authorizeAdminRequest } from '@/lib/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { FEATURES, type AccessLevel } from '@/lib/feature-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LEVELS: AccessLevel[] = ['none', 'view', 'manage'];
const LOCKED_ROLES = ['ADMIN', 'MANAGER', 'SUPER_ADMIN'];
const FEATURE_KEYS = new Set(FEATURES.map((f) => f.key));

type SupabaseLike = ReturnType<typeof getSupabaseAdminClient>;

async function readCurrentOverrides(supabase: SupabaseLike) {
  const { data, error } = await supabase
    .from('feature_access_overrides')
    .select('user_id, feature_key, level')
    .limit(5000);
  if (error) throw new Error(error.message);
  return data || [];
}

async function readCurrentDefaults(supabase: SupabaseLike) {
  const { data, error } = await supabase
    .from('feature_access_defaults')
    .select('role, feature_key, level')
    .limit(5000);
  if (error) throw new Error(error.message);
  return data || [];
}

export async function GET(req: NextRequest) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }
  try {
    const supabase = getSupabaseAdminClient();
    const [defaults, overrides] = await Promise.all([readCurrentDefaults(supabase), readCurrentOverrides(supabase)]);
    return NextResponse.json({ defaults, overrides });
  } catch (err) {
    return NextResponse.json(
      { error: 'Feature access tables unavailable. Apply the feature access migration first.' },
      { status: 503 },
    );
  }
}

interface RoleDefaultChange { role: string; feature_key: string; level: AccessLevel }
interface OverrideChange { user_id: string; feature_key: string; level: AccessLevel | null }

export async function PUT(req: NextRequest) {
  const caller = await authorizeAdminRequest(req, { allowManagers: true });
  if (!caller) {
    return NextResponse.json({ error: 'Admin privileges required.' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const roleDefaults: RoleDefaultChange[] = Array.isArray(body?.roleDefaults) ? body.roleDefaults : [];
    const overrides: OverrideChange[] = Array.isArray(body?.overrides) ? body.overrides : [];
    if (roleDefaults.length === 0 && overrides.length === 0) {
      return NextResponse.json({ error: 'No changes supplied.' }, { status: 400 });
    }
    for (const change of [...roleDefaults, ...overrides]) {
      if (!FEATURE_KEYS.has(change.feature_key)) {
        return NextResponse.json({ error: `Unknown feature: ${change.feature_key}` }, { status: 400 });
      }
      if (change.level !== null && change.level !== undefined && !LEVELS.includes(change.level as AccessLevel)) {
        return NextResponse.json({ error: `Invalid level for ${change.feature_key}.` }, { status: 400 });
      }
    }
    for (const change of roleDefaults) {
      if (LOCKED_ROLES.includes(String(change.role).toUpperCase())) {
        return NextResponse.json(
          { error: `Role defaults for ${change.role} are locked at full access and cannot be changed.` },
          { status: 400 },
        );
      }
    }

    const supabase = getSupabaseAdminClient();
    const currentDefaults = await readCurrentDefaults(supabase);
    const currentOverrides = await readCurrentOverrides(supabase);
    const defaultLevel = (role: string, feature: string) =>
      currentDefaults.find((d: any) => d.role === role && d.feature_key === feature)?.level ?? 'none';
    const overrideLevel = (userId: string, feature: string) =>
      currentOverrides.find((o: any) => o.user_id === userId && o.feature_key === feature)?.level ?? null;

    // Managers cannot override admin accounts (server-side, from DB roles).
    if (caller.role === 'MANAGER' && overrides.length > 0) {
      const targetIds = [...new Set(overrides.map((o) => o.user_id))];
      const { data: targets } = await supabase
        .from('profiles')
        .select('id, role, is_super_admin')
        .in('id', targetIds);
      const adminTarget = (targets || []).find((t: any) =>
        t.is_super_admin === true || ['ADMIN', 'SUPER_ADMIN'].includes(String(t.role || '').toUpperCase()));
      if (adminTarget) {
        return NextResponse.json(
          { error: 'Managers cannot change feature access for administrator accounts.' },
          { status: 403 },
        );
      }
    }

    const changes: Array<Record<string, unknown>> = [];
    for (const c of roleDefaults) {
      changes.push({ kind: 'role_default', role: c.role, feature_key: c.feature_key, old_level: defaultLevel(c.role, c.feature_key), new_level: c.level });
    }
    for (const o of overrides) {
      changes.push({ kind: 'user_override', user_id: o.user_id, feature_key: o.feature_key, old_level: overrideLevel(o.user_id, o.feature_key), new_level: o.level });
    }

    // Trace first (fail closed): if the log table is unavailable, abort.
    for (const change of changes) {
      const { error: logError } = await supabase.from('admin_action_log').insert({
        actor_id: caller.uid,
        actor_email: caller.email,
        action: 'FEATURE_ACCESS_UPDATE',
        target_type: change.kind === 'role_default' ? 'role' : 'profile',
        target_id: change.kind === 'role_default' ? String(change.role) : String(change.user_id),
        snapshot: { ...change, actor_role: caller.role },
      });
      if (logError) {
        return NextResponse.json(
          { error: 'Admin action log unavailable. Apply the feature access migration before changing access. No changes were saved.' },
          { status: 503 },
        );
      }
    }

    for (const c of roleDefaults) {
      const { error } = await supabase
        .from('feature_access_defaults')
        .upsert(
          { role: c.role, feature_key: c.feature_key, level: c.level, updated_by: caller.uid, updated_at: new Date().toISOString() },
          { onConflict: 'role,feature_key' },
        );
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
    for (const o of overrides) {
      if (o.level === null || o.level === undefined) {
        const { error } = await supabase
          .from('feature_access_overrides')
          .delete()
          .eq('user_id', o.user_id)
          .eq('feature_key', o.feature_key);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        const { error } = await supabase
          .from('feature_access_overrides')
          .upsert(
            { user_id: o.user_id, feature_key: o.feature_key, level: o.level, updated_by: caller.uid, updated_at: new Date().toISOString() },
            { onConflict: 'user_id,feature_key' },
          );
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }

    return NextResponse.json({ updated: changes.length, changes });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update feature access.' },
      { status: 500 },
    );
  }
}
