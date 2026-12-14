'use client';

import { useMemo } from 'react';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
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
  const { profile, role, isSuperAdmin } = useProfile();
  const firestore = useDb();

  const defaultsQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'feature_access_defaults'));
  }, [firestore]);
  const { data: defaultsRows } = useCollection<DefaultsRow>(defaultsQuery);

  const userId = profile?.uid || profile?.id || null;
  const overridesQuery = useMemoSupabase(() => {
    if (!firestore || !userId) return null;
    return query(collection(firestore, 'feature_access_overrides'), where('user_id', '==', userId));
  }, [firestore, userId]);
  const { data: overrideRows } = useCollection<OverrideRow>(overridesQuery);

  const subject: FeatureAccessSubject = useMemo(() => ({
    userId,
    role: role || profile?.role,
    isSuperAdmin,
    status: profile?.status,
    disabled: profile?.disabled,
    assignedUnits: profile?.assignedUnits || [],
  }), [userId, role, profile, isSuperAdmin]);

  const maps: FeatureLevelMaps = useMemo(() => {
    const defaults: Record<string, Partial<Record<string, AccessLevel>>> = {};
    for (const row of defaultsRows || []) {
      if (!row.role || !row.feature_key) continue;
      (defaults[row.role] ??= {})[row.feature_key] = row.level;
    }
    const overrides: Record<string, AccessLevel> = {};
    for (const row of overrideRows || []) {
      if (row.feature_key) overrides[row.feature_key] = row.level;
    }
    return {
      defaults: defaultsRows && defaultsRows.length > 0 ? defaults : undefined,
      overrides: overrideRows && overrideRows.length > 0 ? overrides : undefined,
    };
  }, [defaultsRows, overrideRows]);

  const level = useMemo(
    () => (featureKey: string) => resolveFeatureAccess(subject, featureKey, maps),
    [subject, maps],
  );
  const has = useMemo(
    () => (featureKey: string, min: AccessLevel = 'view') => level(featureKey) !== 'none' && (min === 'view' || level(featureKey) === 'manage'),
    [level],
  );

  return { subject, level, has, defaults: maps.defaults, overrides: maps.overrides };
}
