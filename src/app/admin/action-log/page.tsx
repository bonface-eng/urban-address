'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCcw, ScrollText, ShieldAlert } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getAuth } from '@/lib/db';
import { useProfile } from '@/hooks/use-profile';
import { can } from '@/lib/permissions';
import { toast } from '@/hooks/use-toast';

interface ActionLogEntry {
  id: string;
  actor_id: string;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  snapshot: any;
  created_at: string;
}

const ACTION_OPTIONS = [
  'ALL',
  'INVENTORY_DELETE',
  'SERVICE_DELETE',
  'STAFF_DELETE',
] as const;

export default function AdminActionLogPage() {
  const { role, isSuperAdmin, loading: profileLoading } = useProfile();
  const canView = can({ role, isSuperAdmin }, 'admin.actionLog.view');
  const [entries, setEntries] = useState<ActionLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [actorFilter, setActorFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const params = new URLSearchParams();
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      if (actorFilter.trim()) params.set('actor', actorFilter.trim());
      if (fromDate) params.set('from', new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) params.set('to', new Date(`${toDate}T23:59:59.999`).toISOString());
      const query = params.toString();
      const res = await fetch(`/api/admin/action-log${query ? `?${query}` : ''}`, {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'Failed to load admin activity log.');
      setEntries(Array.isArray(body.entries) ? body.entries : []);
    } catch (err: any) {
      setError(err.message);
      toast({ variant: 'destructive', title: 'Could not load activity log', description: err.message });
    } finally {
      setLoading(false);
    }
  }, [actionFilter, actorFilter, fromDate, toDate]);

  useEffect(() => {
    if (canView) void loadEntries();
  }, [canView, loadEntries]);

  if (profileLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!canView) {
    return (
      <Card className="mx-auto mt-10 max-w-lg border-red-100">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <ShieldAlert className="h-8 w-8 text-red-500" />
          <p className="text-sm font-bold text-red-700">Administrator privileges are required to view the admin activity log.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 pb-20 max-w-[1400px] mx-auto ua-compact-page">
      <PageHeader
        title="Admin Activity Log"
        breadcrumb={['Administration', 'Admin Activity Log']}
        description="Trace of permanent deletions and other destructive admin actions, including a snapshot of each deleted row for manual restoration."
      />

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="action-log-action">Action</Label>
            <Select value={actionFilter} onValueChange={setActionFilter}>
              <SelectTrigger id="action-log-action" className="h-10 w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACTION_OPTIONS.map((a) => (
                  <SelectItem key={a} value={a}>{a === 'ALL' ? 'All actions' : a}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 flex-1 min-w-0">
            <Label htmlFor="action-log-actor">Actor ID</Label>
            <Input id="action-log-actor" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} placeholder="Filter by actor user ID" className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="action-log-from">From</Label>
            <Input id="action-log-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="action-log-to">To</Label>
            <Input id="action-log-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-10" />
          </div>
          <Button type="button" onClick={() => void loadEntries()} disabled={loading} className="h-10 gap-2">
            {loading ? <RefreshCcw className="h-4 w-4 animate-spin" /> : <ScrollText className="h-4 w-4" />}
            Refresh
          </Button>
        </CardContent>
      </Card>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-zinc-100">
          <CardTitle className="text-sm">Recorded actions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex min-h-48 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : entries.length === 0 ? (
            <p className="p-10 text-center text-sm text-zinc-500">No admin actions recorded for the selected filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Snapshot</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap text-xs">{new Date(entry.created_at).toLocaleString()}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px] font-bold">{entry.action}</Badge></TableCell>
                      <TableCell className="text-xs">
                        <span className="block font-semibold">{entry.actor_email || '—'}</span>
                        <span className="block text-zinc-400">{entry.actor_id}</span>
                      </TableCell>
                      <TableCell className="text-xs">
                        <span className="block font-semibold">{entry.target_type || '—'}</span>
                        <span className="block max-w-[220px] truncate text-zinc-400" title={entry.target_id || ''}>{entry.target_id}</span>
                      </TableCell>
                      <TableCell className="max-w-[320px]">
                        <span className="block truncate text-xs text-zinc-500" title={JSON.stringify(entry.snapshot || {})}>
                          {entry.snapshot?.row?.name || entry.snapshot?.name || entry.snapshot?.row?.email || '—'}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
