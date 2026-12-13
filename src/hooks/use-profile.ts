'use client';

import React, { createContext, useContext, useMemo, useState, useEffect } from 'react';
import { doc } from '@/lib/db';
import { useDb, useUser, useDoc } from '@/lib/data';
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

  const userDocRef = useMemo(() => {
    if (!firestore || !user?.uid) return null;
    return doc(firestore, 'users', user.uid);
  }, [firestore, user?.uid]);

  const { data: firestoreProfile, loading: profileLoading } = useDoc<UserProfile>(userDocRef);
  const isPrimarySuperAdmin = user?.uid === PRIMARY_SUPER_ADMIN_ID;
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
   */
  const resolvedRole = useMemo(() => {
    if (!user || isDisabled || (firestoreProfile?.accountType === 'STAFF' && !approvalAllowsAccess)) return null;
    if (isPrimarySuperAdmin) return 'SUPER_ADMIN';
    if (firestoreProfile?.role) return firestoreProfile.role;
    return authLoading ? null : 'CLIENT';
  }, [user, isDisabled, firestoreProfile, isPrimarySuperAdmin, approvalAllowsAccess, authLoading]);

  // Kitchen Guard: True when role is explicitly KITCHEN (KDS-only access)
  const isKitchen = useMemo(() => firestoreProfile?.role === 'KITCHEN' && isEmployee, [firestoreProfile, isEmployee]);

  const value = useMemo(() => ({
    profile: firestoreProfile || null,
    // Once a user profile role is known, the staff workspace can render without
    // waiting for the secondary admin-whitelist lookup. That lookup still runs
    loading: authLoading || profileLoading || !mounted,
    role: resolvedRole,
    isEmployee,
    isAdmin,
    isSuperAdmin,
    isPrimarySuperAdmin,
    isKitchen
  }), [firestoreProfile, authLoading, profileLoading, mounted, resolvedRole, isEmployee, isAdmin, isSuperAdmin, isPrimarySuperAdmin, isKitchen]);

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
