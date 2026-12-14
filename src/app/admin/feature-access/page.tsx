'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Lock, RefreshCcw, RotateCcw, ShieldAlert } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getAuth } from '@/lib/db';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
import { collection, query, orderBy } from '@/lib/db';
import { useProfile } from '@/hooks/use-profile';
import { useFeatureAccess } from '@/hooks/use-feature-access';
import {
  FEATURES,
  FEATURE_ROLES,
  ROLE_DEFAULTS,
  resolveFeatureAccess,
  type AccessLevel,
} from '@/lib/feature-access';
import { getVisibleNavGroups } from '@/components/layout/navigation-config';
import type { UserProfile } from '@/lib/types';
import { toast } from '@/hooks/use-toast';

const LEVELS: AccessLevel[] = ['none', 'view', 'manage'];
const LOCKED_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MANAGER'];
const MATRIX_ROLES = ['SUPERVISOR', 'CASHIER', 'CASHIER_CARWASH', 'STOREKEEPER', 'ATTENDANT', 'KITCHEN'] as const;

interface DefaultsRow { role: string; feature_key: string; level: AccessLevel }
interface OverrideRow { user_id: string; feature_key: string; level: AccessLevel }

export default function FeatureAccessPage() {
  const { profile, role, isSuperAdmin } = useProfile();
  const firestore = useDb();
  const { level } = useFeatureAccess();
  const canOpen = level('staff_registry') === 'manage';

  const [defaultsRows, setDefaultsRows] = useState<DefaultsRow[]>([]);
  const [overridesRows, setOverridesRows] = useState<OverrideRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [pendingDefaults, setPendingDefaults] = useState<Record<string, AccessLevel>>({});
  const [pendingOverrides, setPendingOverrides] = useState<Record<string, AccessLevel | null>>({});
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>('');

  const usersQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'users'), orderBy('createdAt', 'desc'));
  }, [firestore]);
  const { data: allUsers } = useCollection<UserProfile>(usersQuery);
  const staffList = useMemo(
    () => (allUsers || []).filter(u => u.accountType === 'STAFF' && u.approvalStatus !== 'pending' || (u.role !== 'CLIENT' && u.role !== undefined && u.approvalStatus !== 'pending')),
    [allUsers],
  );
  const selectedUser = staffList.find(u => u.uid === selectedUserId) || null;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const res = await fetch('/api/admin/feature-access', {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'Failed to load feature access.');
      setDefaultsRows(Array.isArray(body.defaults) ? body.defaults : []);
      setOverridesRows(Array.isArray(body.overrides) ? body.overrides : []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canOpen) void load();
  }, [canOpen, load]);

  const dbDefaults = useMemo(() => {
    const map: Record<string, Partial<Record<string, AccessLevel>>> = {};
    for (const r of defaultsRows) (map[r.role] ??= {})[r.feature_key] = r.level;
    return map;
  }, [defaultsRows]);

  const defaultFor = (roleKey: string, featureKey: string): AccessLevel =>
    pendingDefaults[`${roleKey}|${featureKey}`] ?? dbDefaults[roleKey]?.[featureKey] ?? ROLE_DEFAULTS[roleKey]?.[featureKey] ?? 'none';

  const overrideFor = (userId: string, featureKey: string): AccessLevel | null => {
    const pendingKey = `${userId}|${featureKey}`;
    if (pendingKey in pendingOverrides) return pendingOverrides[pendingKey];
    return overridesRows.find(o => o.user_id === userId && o.feature_key === featureKey)?.level ?? null;
  };

  const effectiveFor = (user: UserProfile, featureKey: string): AccessLevel => {
    const ov = overrideFor(user.uid, featureKey);
    return resolveFeatureAccess(
      { userId: user.uid, role: user.role, isSuperAdmin: user.isSuperAdmin === true || user.uid === profile?.uid && isSuperAdmin, status: user.status, disabled: user.disabled, assignedUnits: user.assignedUnits || [] },
      featureKey,
      { defaults: dbDefaults, overrides: ov ? { [featureKey]: ov } : undefined },
    );
  };

  const pendingChanges = useMemo(() => {
    const changes: Array<{ kind: string; label: string; from: string; to: string }> = [];
    for (const [key, levelValue] of Object.entries(pendingDefaults)) {
      const [roleKey, featureKey] = key.split('|');
      changes.push({ kind: 'Role default', label: `${roleKey} · ${featureKey}`, from: dbDefaults[roleKey]?.[featureKey] ?? ROLE_DEFAULTS[roleKey]?.[featureKey] ?? 'none', to: levelValue ?? 'none' });
    }
    for (const [key, levelValue] of Object.entries(pendingOverrides)) {
      const [userId, featureKey] = key.split('|');
      const user = staffList.find(u => u.uid === userId);
      changes.push({ kind: 'Override', label: `${user?.displayName || userId} · ${featureKey}`, from: overridesRows.find(o => o.user_id === userId && o.feature_key === featureKey)?.level ?? 'role default', to: levelValue ?? 'reset to role default' });
    }
    return changes;
  }, [pendingDefaults, pendingOverrides, dbDefaults, overridesRows, staffList]);

  const saveChanges = async () => {
    setSaving(true);
    setError('');
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const roleDefaults = Object.entries(pendingDefaults).map(([key, level]) => {
        const [roleKey, feature_key] = key.split('|');
        return { role: roleKey, feature_key, level };
      });
      const overrides = Object.entries(pendingOverrides).map(([key, level]) => {
        const [user_id, feature_key] = key.split('|');
        return { user_id, feature_key, level };
      });
      const res = await fetch('/api/admin/feature-access', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ roleDefaults, overrides }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'Failed to save feature access.');
      toast({ title: 'Feature access updated', description: `${body.updated ?? pendingChanges.length} change(s) saved and logged.` });
      setPendingDefaults({});
      setPendingOverrides({});
      setAwaitingConfirm(false);
      await load();
    } catch (err: any) {
      setError(err.message);
      toast({ variant: 'destructive', title: 'Save failed', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (!canOpen) {
    return (
      <Card className="mx-auto mt-10 max-w-lg border-red-100">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <ShieldAlert className="h-8 w-8 text-red-500" />
          <p className="text-sm font-bold text-red-700">Only administrators and managers can open Feature Access.</p>
        </CardContent>
      </Card>
    );
  }

  const previewGroups = selectedUser
    ? getVisibleNavGroups({
        role: selectedUser.role,
        isSuperAdmin: selectedUser.isSuperAdmin === true,
        assignedUnits: selectedUser.assignedUnits || [],
        resolveFeature: (key) => effectiveFor(selectedUser, key),
      })
    : [];

  const sections = [...new Set(FEATURES.map(f => f.section))];

  return (
    <div className="space-y-6 pb-20 max-w-[1400px] mx-auto ua-compact-page">
      <PageHeader
        title="Feature Access"
        breadcrumb={['Administration', 'Feature Access']}
        description="Choose what each role and staff account can see and do. Admin and Manager access is always full and locked. Changes apply on next session refresh and are logged."
      />

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</div>
      )}

      {pendingChanges.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/60">
          <CardContent className="space-y-3 p-4">
            <p className="text-xs font-black uppercase tracking-widest text-amber-800">{pendingChanges.length} pending change(s)</p>
            <ul className="space-y-1 text-xs text-amber-900">
              {pendingChanges.map((c, i) => (
                <li key={i}>[{c.kind}] {c.label}: <strong>{c.from}</strong> → <strong>{c.to}</strong></li>
              ))}
            </ul>
            {!awaitingConfirm ? (
              <div className="flex gap-2">
                <Button type="button" onClick={() => setAwaitingConfirm(true)} className="h-10 px-4 text-[10px] font-black uppercase tracking-widest">Review & save</Button>
                <Button type="button" variant="outline" onClick={() => { setPendingDefaults({}); setPendingOverrides({}); }} className="h-10 px-4 text-[10px] font-bold uppercase tracking-widest">Discard</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-bold text-amber-900">Confirm saving these access changes?</p>
                <Button type="button" disabled={saving} onClick={() => void saveChanges()} className="h-10 px-4 text-[10px] font-black uppercase tracking-widest">
                  {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Confirm save
                </Button>
                <Button type="button" variant="outline" disabled={saving} onClick={() => setAwaitingConfirm(false)} className="h-10 px-4 text-[10px] font-bold uppercase tracking-widest">Back</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b border-zinc-100">
          <CardTitle className="text-sm">Role defaults matrix</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex min-h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Feature</TableHead>
                    {[...LOCKED_ROLES, ...MATRIX_ROLES].map((r) => (
                      <TableHead key={r} className="text-center">{r === 'CASHIER_CARWASH' ? 'CASHIER (Carwash)' : r}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sections.map((section) => (
                    <React.Fragment key={section}>
                      <TableRow className="bg-zinc-50/70">
                        <TableCell colSpan={1 + LOCKED_ROLES.length + MATRIX_ROLES.length} className="py-2 text-[10px] font-black uppercase tracking-widest text-zinc-500">{section}</TableCell>
                      </TableRow>
                      {FEATURES.filter(f => f.section === section).map((feature) => (
                        <TableRow key={feature.key}>
                          <TableCell className="pl-5">
                            <span className="block text-xs font-bold">{feature.label}</span>
                            <span className="block text-[10px] text-zinc-400">{feature.key}</span>
                          </TableCell>
                          {LOCKED_ROLES.map((r) => (
                            <TableCell key={r} className="text-center">
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-zinc-400" title="Locked at full access">
                                <Lock className="h-3 w-3" aria-hidden="true" /> manage
                              </span>
                            </TableCell>
                          ))}
                          {MATRIX_ROLES.map((r) => (
                            <TableCell key={r} className="text-center">
                              <Select
                                value={defaultFor(r, feature.key)}
                                onValueChange={(v) => setPendingDefaults(prev => ({ ...prev, [`${r}|${feature.key}`]: v as AccessLevel }))}
                              >
                                <SelectTrigger className="h-8 w-24 mx-auto text-[10px] font-bold uppercase" aria-label={`${r} ${feature.label}`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {LEVELS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </React.Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-zinc-100">
          <CardTitle className="text-sm">Per-staff access & preview</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-4">
          <div className="space-y-1.5 max-w-md">
            <Label htmlFor="feature-staff-select">Staff member</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger id="feature-staff-select" className="h-11">
                <SelectValue placeholder="Select a staff member" />
              </SelectTrigger>
              <SelectContent>
                {staffList.map((u) => (
                  <SelectItem key={u.uid} value={u.uid}>{u.displayName} ({u.role})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedUser && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-black uppercase tracking-widest text-zinc-500">Effective access — {selectedUser.displayName}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      const next = { ...pendingOverrides };
                      for (const f of FEATURES) delete next[`${selectedUser.uid}|${f.key}`];
                      // Explicit reset: mark every override for removal.
                      for (const o of overridesRows.filter(o => o.user_id === selectedUser.uid)) next[`${selectedUser.uid}|${o.feature_key}`] = null;
                      setPendingOverrides(next);
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset to role default
                  </Button>
                </div>
                <div className="max-h-[480px] overflow-y-auto rounded-xl border border-zinc-100">
                  <Table>
                    <TableBody>
                      {FEATURES.map((feature) => {
                        const ov = overrideFor(selectedUser.uid, feature.key);
                        const eff = effectiveFor(selectedUser, feature.key);
                        return (
                          <TableRow key={feature.key}>
                            <TableCell className="py-2">
                              <span className="block text-xs font-semibold">{feature.label}</span>
                              <span className="block text-[10px] text-zinc-400">
                                {ov ? 'override' : 'role default'} · effective: {eff}
                              </span>
                            </TableCell>
                            <TableCell className="py-2 text-right">
                              <Select
                                value={ov ?? eff}
                                disabled={selectedUser.role === 'ADMIN' || selectedUser.role === 'SUPER_ADMIN' || selectedUser.role === 'MANAGER'}
                                onValueChange={(v) => setPendingOverrides(prev => ({ ...prev, [`${selectedUser.uid}|${feature.key}`]: v as AccessLevel }))}
                              >
                                <SelectTrigger className="h-8 w-24 ml-auto text-[10px] font-bold uppercase" aria-label={`${feature.label} for ${selectedUser.displayName}`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {LEVELS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void load()}>
                  <RefreshCcw className="h-3.5 w-3.5" /> Reload saved access
                </Button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-black uppercase tracking-widest text-zinc-500">Preview as this user (sidebar)</p>
                <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 p-4" aria-label={`Sidebar preview for ${selectedUser.displayName}`}>
                  {previewGroups.length === 0 && <p className="text-xs text-zinc-500">No sidebar items would be visible.</p>}
                  {previewGroups.map((group) => (
                    <div key={group.title} className="mb-3 last:mb-0">
                      <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--ua-muted-text)]">{group.title}</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {group.items.map((item) => (
                          <li key={item.href}>
                            <Badge variant="outline" className="bg-white text-[10px] font-semibold">{item.label}</Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="mt-3 text-[10px] text-zinc-400">Read-only preview — no session is impersonated.</p>
                </div>
                <div className="space-y-1.5 max-w-sm">
                  <Label htmlFor="preview-user">Preview user (quick switch)</Label>
                  <Input id="preview-user" value={selectedUser.displayName} readOnly className="h-10" />
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
