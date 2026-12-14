'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useDb, useCollection, useMemoSupabase, useUser } from '@/lib/data';
import { collection, query, where } from '@/lib/db';
import { useProfile } from '@/hooks/use-profile';
import {
  resolveFeatureAccess,
  type AccessLevel,
  type FeatureAccessSubject,
  type FeatureLevelMaps,
} from '@/lib/feature-access';

interface DefaultsRow {
  id?: string;
  role: string;
  feature_key: string;
  level: AccessLevel;
}

interface OverrideRow {
  id?: string;
  user_id: string;
  feature_key: string;
  level: AccessLevel;
}

/**
 * Current user's effective feature access.
 * Loads role defaults + own overrides from Supabase (RLS-scoped); falls back
 * to the in-code registry defaults until the feature-access migration is
 * applied or while loading, so access never breaks. Revocations take
 * effect on the next realtime snapshot / session refresh.
 */
export function useFeatureAccess() {
  const { profile, role, isSuperAdmin, loading: profileLoading } = useProfile();
  const { user, loading: authLoading } = useUser();
  const db = useDb();
  const canQuery = !!db && !!user?.uid && !authLoading;
  const warnedRef = useRef(false);

  // Query only when authenticated. Suppress global "Access Restricted" toasts:
  // these are background config reads and the resolver falls back to safe code
  // defaults. Real access is still enforced by server/RLS on actual actions.
  const defaultsQuery = useMemoSupabase(
    () => (canQuery ? collection(db!, 'feature_access_defaults') : null),
    [db, canQuery]
  );
  const overridesQuery = useMemoSupabase(() => {
    // Overrides are keyed by profile id (FK -> profiles.id). Only query when
    // the signed-in user's profile id is known to avoid mismatched/early reads.
    if (!canQuery || !profile?.id) return null;
    return query(collection(db!, 'feature_access_overrides'), where('user_id', '==', profile.id));
  }, [db, canQuery, profile?.id]);

  const { data: defaultsRows, loading: defaultsLoading, error: defaultsError } = useCollection<DefaultsRow>(defaultsQuery, { suppressPermissionEvent: true });
  const { data: overrideRows, loading: overridesLoading, error: overridesError } = useCollection<OverrideRow>(overridesQuery, { suppressPermissionEvent: true });

  useEffect(() => {
    const err = defaultsError || overridesError;
    if (!err || warnedRef.current) return;
    warnedRef.current = true;
    // Diagnostic only; do not surface as a blocking auth failure.
    console.warn('[FEATURE_ACCESS] Permission/config read failed; using safe code defaults.', err);
  }, [defaultsError, overridesError]);

  const maps = useMemo<FeatureLevelMaps | undefined>(() => {
    if (!defaultsRows && !overrideRows) return undefined;
    const defaults: FeatureLevelMaps['defaults'] = {};
    for (const row of defaultsRows || []) {
      if (!row?.role || !row?.feature_key) continue;
      (defaults[row.role] ||= {})[row.feature_key] = row.level;
    }
    const overrides: FeatureLevelMaps['overrides'] = {};
    for (const row of overrideRows || []) {
      if (!row?.feature_key) continue;
      overrides[row.feature_key] = row.level;
    }
    return { defaults, overrides };
  }, [defaultsRows, overrideRows]);

  const subject = useMemo<FeatureAccessSubject | null>(() => {
    if (!profile && !role) return null;
    // Build from role/profile. When profile is still loading we still resolve
    // from code defaults by role so the workspace nav doesn't go empty; once the
    // profile loads, disabled/status/unit restrictions are applied.
    return {
      role,
      isSuperAdmin,
      disabled: profile?.disabled ?? undefined,
      status: profile?.status ?? null,
      assignedUnits: profile?.assignedUnits ?? null,
    };
  }, [profile, role, isSuperAdmin]);

  const level = useCallback((featureKey: string): AccessLevel => {
    if (!subject) return 'none';
    return resolveFeatureAccess(subject, featureKey, maps);
  }, [subject, maps]);

  const has = useCallback((featureKey: string, minLevel: AccessLevel = 'view') => {
    const l = level(featureKey);
    return minLevel === 'manage' ? l === 'manage' : l !== 'none';
  }, [level]);
  const canView = useCallback((featureKey: string) => has(featureKey, 'view'), [has]);
  const canManage = useCallback((featureKey: string) => has(featureKey, 'manage'), [has]);

  return {
    level,
    canView,
    canManage,
    has,
    // This hook reads feature config (defaults + own overrides). "Ready" means
    // the initial read completed (data or safe fallback) so the UI can render.
    loading: profileLoading || authLoading || defaultsLoading || (!!user?.uid && !!profile?.id && overridesLoading),
    subject,
  };
}
