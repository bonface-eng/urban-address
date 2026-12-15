'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDb, useUser } from '@/lib/data';
import {
  collection,
  query,
  where,
  executeQuery,
} from '@/lib/db';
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
 *
 * Fetches role defaults + own overrides from Supabase once (no realtime
 * subscription). Real-time updates to feature_access_defaults/overrides would
 * cause the sidebar to flicker from populated → empty. Server/RLS still enforce
 * actual actions; the client falls back to in-code defaults (ROLE_DEFAULTS).
 * Revocations take effect on the next real session / login.
 */
export function useFeatureAccess() {
  const { profile, role, isSuperAdmin, loading: profileLoading } = useProfile();
  const { user, loading: authLoading } = useUser();
  const db = useDb();
  const canQuery = !!db && !!user?.uid && !authLoading;

  // --- defaults (role-level) - one-time fetch ---
  const [defaultsRows, setDefaultsRows] = useState<DefaultsRow[]>([]);
  const [defaultsError, setDefaultsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (!canQuery) {
      setDefaultsRows([]);
      setDefaultsError(null);
      return;
    }

    ;(async () => {
      try {
        const q = collection(db!, 'feature_access_defaults');
        const snap = await executeQuery(q);
        // snap.docs is the array of DocumentSnapshots; use .data() method
        const rows: DefaultsRow[] = (snap.docs || []).map((d) => {
          const data = d.data();
          return {
            id: d.id,
            role: data?.role || '',
            feature_key: data?.feature_key || '',
            level: data?.level as AccessLevel || 'none',
          };
        });
        if (active) setDefaultsRows(rows);
      } catch (e: any) {
        if (active) setDefaultsError(e.message);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, canQuery]);

  // --- overrides (per-user) - one-time fetch ---
  const [overrideRows, setOverrideRows] = useState<OverrideRow[]>([]);
  const [overridesError, setOverridesError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (!canQuery || !profile?.id) {
      setOverrideRows([]);
      setOverridesError(null);
      return;
    }

    ;(async () => {
      try {
        const q = query(
          collection(db!, 'feature_access_overrides'),
          where('user_id', '==', profile.id)
        );
        const snap = await executeQuery(q);
        const rows: OverrideRow[] = (snap.docs || []).map((d) => {
          const data = d.data();
          return {
            id: d.id,
            user_id: data?.user_id || '',
            feature_key: data?.feature_key || '',
            level: data?.level as AccessLevel || 'none',
          };
        });
        if (active) setOverrideRows(rows);
      } catch (e: any) {
        if (active) setOverridesError(e.message);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, canQuery, profile?.id]);

  const maps = useMemo<FeatureLevelMaps | undefined>(() => {
    if (defaultsRows.length === 0 && overrideRows.length === 0) return undefined;

    const defaults: FeatureLevelMaps['defaults'] = {};
    for (const row of defaultsRows) {
      if (!row.role || !row.feature_key) continue;
      (defaults[row.role] ||= {})[row.feature_key] = row.level;
    }
    const overrides: FeatureLevelMaps['overrides'] = {};
    for (const row of overrideRows) {
      if (!row.feature_key) continue;
      overrides[row.feature_key] = row.level;
    }
    return { defaults, overrides };
  }, [defaultsRows, overrideRows]);

  const subject = useMemo<FeatureAccessSubject | null>(() => {
    if (!profile && !role) return null;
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

  // "Ready" means the initial read completed (data or safe fallback) so the UI can render.
  // Fetches are one-time (no realtime subscription), so no separate loading state
  // is needed beyond the profile/auth loading.
  return {
    level,
    canView,
    canManage,
    has,
    loading: profileLoading || authLoading,
    subject,
  };
}
