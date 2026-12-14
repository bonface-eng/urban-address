'use client';

import React, { createContext, useContext, useMemo, useState, useEffect } from 'react';
import { collection, query, where } from '@/lib/db';
import { useDb, useUser, useCollection } from '@/lib/data';
import { UserProfile, UserRole } from '@/lib/types';
import { PRIMARY_SUPER_ADMIN_ID } from '@/lib/primary-admin';

interface ProfileContextType {
  profile: UserProfile | null;
  loading: boolean;
  role: UserRole | null;
  isEmployee: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isPrimarySuperAdmin: boolean;
  /** True when the signed-in user holds the KITCHEN role (KDS access). */
  isKitchen: boolean;
}

const ProfileContext = createContext<ProfileContextType | undefined>(undefined);

/**
 * ProfileProvider
 * Centralized identity and session management.
 * Provides synchronized access to the logged-in user's profile and system role.
 */
export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useUser();
  const firestore = useDb();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Resolve own profile by the real Supabase auth UUID (profiles.id).
  // Do NOT rely on profiles.uid / legacy Firebase uid mapping for self lookup:
  // a mismatch there leaves role unresolved and the workspace nav empty.
  const profileQuery = useMemo(() => {
    if (!firestore || !user?.id) return null;
    return query(collection(firestore, 'users'), where('id', '==', user.id));
  }, [firestore, user?.id]);

  const { data: profileRows, loading: profileLoading } = useCollection<UserProfile>(profileQuery);

  // Legacy fallback: some migrated records may only match by profiles.uid.
  // This runs only when the primary (id) lookup completed with no match.
  const fallbackByUidQuery = useMemo(() => {
    if (!firestore || !user?.uid) return null;
    if (user.uid === user.id) return null;
    if (profileLoading) return null;
    if (profileRows && profileRows.length > 0) return null;
    return query(collection(firestore, 'users'), where('uid', '==', user.uid));
  }, [firestore, user?.uid, user?.id, profileLoading, profileRows]);

  const { data: fallbackRows, loading: fallbackLoading } = useCollection<UserProfile>(fallbackByUidQuery);
  const firestoreProfile = profileRows?.[0] || fallbackRows?.[0] || null;
  const isPrimarySuperAdmin = (user?.id || user?.uid) === PRIMARY_SUPER_ADMIN_ID;
  const approvalStatus = firestoreProfile?.approvalStatus || 'legacy';
  const approvalAllowsAccess = approvalStatus === 'approved' || approvalStatus === 'legacy';
  const isDisabled = Boolean(firestoreProfile?.disabled) || ['suspended', 'deactivated', 'deleted'].includes(firestoreProfile?.status || '');
  const isSuperAdmin = useMemo(() =>
    !isDisabled && approvalAllowsAccess && (
      isPrimarySuperAdmin ||
      (firestoreProfile?.role === 'SUPER_ADMIN' && firestoreProfile.isSuperAdmin === true)
    ),
  [isDisabled, approvalAllowsAccess, isPrimarySuperAdmin, firestoreProfile]);
  // MANAGER has full admin parity in the UI (app-admin); suspended/disabled
  // accounts are excluded above via isDisabled. Server endpoints re-verify
  // the database role on every request regardless of this client flag.
  const isAdmin = !isDisabled && approvalAllowsAccess && (isSuperAdmin || firestoreProfile?.role === 'ADMIN' || firestoreProfile?.role === 'MANAGER');

  // Employee Guard: True if any active staff role is detected or Super Admin
  const isEmployee = useMemo(() =>
    !isDisabled && Boolean(
      (firestoreProfile?.accountType === 'STAFF' && firestoreProfile.role !== 'CLIENT' && approvalAllowsAccess)
    ),
  [isDisabled, firestoreProfile, approvalAllowsAccess]);

  /**
   * Final Role Name Resolution
   * Never fall back to CLIENT while the profile is still loading; that would
   * incorrectly blank the staff workspace sidebar. Only fall back once we know
   * there is no staff profile/role for this authenticated user.
   */
  const resolvedRole = useMemo(() => {
    if (!user) return null;
    if (isDisabled || (firestoreProfile?.accountType === 'STAFF' && !approvalAllowsAccess)) return null;
    if (isPrimarySuperAdmin) return 'SUPER_ADMIN';
    if (firestoreProfile?.role) return firestoreProfile.role;
    if (authLoading || profileLoading || fallbackLoading) return null;
    return 'CLIENT';
  }, [user, isDisabled, firestoreProfile, isPrimarySuperAdmin, approvalAllowsAccess, authLoading, profileLoading]);

  // Kitchen Guard: True when role is explicitly KITCHEN (KDS-only access)
  const isKitchen = useMemo(() => firestoreProfile?.role === 'KITCHEN' && isEmployee, [firestoreProfile, isEmployee]);

  const value = useMemo(() => ({
    profile: firestoreProfile || null,
    // Once a user profile role is known, the staff workspace can render without
    // waiting for the secondary admin-whitelist lookup. That lookup still runs
    loading: authLoading || profileLoading || fallbackLoading || !mounted,
    role: resolvedRole,
    isEmployee,
    isAdmin,
    isSuperAdmin,
    isPrimarySuperAdmin,
    isKitchen
  }), [firestoreProfile, authLoading, profileLoading, fallbackLoading, mounted, resolvedRole, isEmployee, isAdmin, isSuperAdmin, isPrimarySuperAdmin, isKitchen]);

  return React.createElement(ProfileContext.Provider, { value }, children);
}

/**
 * useProfile Hook
 * Consumes the global identity context.
 */
export function useProfile() {
  const context = useContext(ProfileContext);
  if (context === undefined) {
    throw new Error('useProfile must be used within a ProfileProvider');
  }
  return context;
}
