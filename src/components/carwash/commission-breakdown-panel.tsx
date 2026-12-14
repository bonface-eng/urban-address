'use client';

import React, { useMemo, useState } from 'react';
import { Download, Info, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
import { collection, query, orderBy } from '@/lib/db';
import { getAuth } from '@/lib/db';
import { toast } from '@/hooks/use-toast';
import { buildCommissionBreakdown } from '@/lib/carwash-commissions-view';
const formatMoney = (n:number)=> (Number(n)||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
type CarwashJob = any; type InventoryItem = any; type CustomerOrder = any;

type LedgerRow = {
  id?: string;
  ticketId: string;
  lineItemId?: string | null;
  attendantId: string;
  attendantName?: string | null;
  serviceName?: string | null;
  productId?: string | null;
  baseAmount?: number | string | null;
  rate?: number | string | null;
  commissionAmount?: number | string | null;
  entryType?: string | null;
  eventKey?: string | null;
  status?: string | null;
  createdAt?: string | number | null;
};

type PayoutRow = { attendantId: string; amount: number; attendantName?: string; period?: string; createdAt?: string };

export function CommissionBreakdownPanel({
  jobs,
  services,
  orders,
  canPayout,
  canManageRates,
}: {
  jobs: CarwashJob[];
  services: InventoryItem[];
  orders: CustomerOrder[];
  canPayout: boolean;
  canManageRates: boolean;
}) {
  const firestore = useDb();
  const [selectedAttendant, setSelectedAttendant] = useState<string>('all');
  const [marking, setMarking] = useState<string | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [payoutsLoaded, setPayoutsLoaded] = useState(false);

  const ledgerQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'carwash_commission_ledger'), orderBy('createdAt', 'desc'));
  }, [firestore]);
  const { data: ledgerRows } = useCollection<LedgerRow>(ledgerQuery);

  const ordersQuery = useMemoSupabase(() => { if (!firestore) return null; return query(collection(firestore, 'orders')); }, [firestore]);
  const { data: liveOrders } = useCollection<any>(ordersQuery);
  const servicesQuery = useMemoSupabase(() => { if (!firestore) return null; return query(collection(firestore, 'carwash_services')); }, [firestore]);
  const { data: liveServices } = useCollection<any>(servicesQuery);
  const ordersById = useMemo(() => {
    const map: Record<string, { plateNumber?: string | null }> = {};
    for (const o of (liveOrders || orders || [])) map[o.id] = { plateNumber: (o as any).carDetails?.plateNumber || (o as any).plateNumber || null };
    return map;
  }, [liveOrders, orders]);
  const svc = (liveServices && liveServices.length > 0 ? liveServices : services) as any[];

  const loadPayouts = async () => {
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const res = await fetch('/api/admin/commissions/payouts', { headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined });
      const body = await res.json().catch(() => null);
      if (res.ok && Array.isArray(body?.payouts)) setPayouts(body.payouts);
      setPayoutsLoaded(true);
    } catch {
      setPayoutsLoaded(true);
    }
  };

  React.useEffect(() => { void loadPayouts(); }, []);

  const breakdown = useMemo(() => buildCommissionBreakdown({
    ledger: (ledgerRows || []) as LedgerRow[],
    jobs: jobs || [],
    services: (services || []) as InventoryItem[],
    payouts,
    ordersById,
  }), [ledgerRows, jobs, services, payouts, ordersById]);

  const visibleRows = useMemo(() => {
    const rows = selectedAttendant === 'all'
      ? breakdown.perAttendant.flatMap(a => a.rows.map(r => ({ ...r, attendantName: a.attendantName, attendantId: a.attendantId })))
      : (breakdown.perAttendant.find(a => a.attendantId === selectedAttendant)?.rows || []).map(r => ({ ...r, attendantName: breakdown.perAttendant.find(a => a.attendantId === selectedAttendant)?.attendantName || '', attendantId: selectedAttendant }));
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [breakdown, selectedAttendant]);

  const exportCsv = () => {
    const header = ['Date', 'Attendant', 'Plate', 'Service', 'Service price', 'Rate %', 'Commission', 'Job status', 'Commission status', 'Ticket'];
    const lines = visibleRows.map(r => [r.date, r.attendantName, r.plate, r.serviceName, r.servicePrice, r.rate ?? '', r.amount, r.jobStatus, r.commissionStatus, r.ticketId]);
    const esc = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = [header, ...lines].map(row => row.map(esc).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `carwash-commissions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const markPaid = async (attendantId: string, attendantName: string, unpaid: number) => {
    if (!canPayout || unpaid <= 0) return;
    const reason = window.prompt(`Mark KES ${formatMoney(unpaid)} as paid for ${attendantName}? Optional note/reason:`, '') ?? '';
    if (reason === null) return;
    setMarking(attendantId);
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const res = await fetch('/api/admin/commissions/mark-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
        body: JSON.stringify({ attendantId, attendantName, amount: unpaid, periodLabel: 'ALL TIME', reason }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'Failed to record payout.');
      toast({ title: 'Commission marked as paid', description: `${attendantName}: KES ${formatMoney(unpaid)} recorded.` });
      await loadPayouts();
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Payout not recorded', description: e.message });
    } finally {
      setMarking(null);
    }
  };

  const ruleExample = useMemo(() => {
    const svc = (services || []).find(s => Number(s.price) > 0 && Number(s.commission) > 0);
    if (!svc) return null;
    const base = Number(svc.price);
    const rate = Number(svc.commission);
    const commission = Math.round((base * rate) / 100 * 100) / 100;
    return { name: svc.name, base, rate, commission };
  }, [services]);

  return (
    <div className="space-y-4">
      <Card className="border-zinc-100">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center gap-2">
            <Info className="h-4 w-4 text-primary" /> How commissions work
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 text-sm text-zinc-700 space-y-2">
          <p>
            Commission is calculated by the database when a car-wash order is paid: <strong>commission = eligible paid base × service commission rate</strong>.
            The eligible base is the service line amount, scaled by the paid portion of the ticket (discounts/partial payment reduce it proportionally).
            The rate comes from the service&apos;s configured commission % (Car Wash Services); if missing, the system falls back to the inventory product commission %.
          </p>
          {ruleExample ? (
            <p className="rounded-lg bg-zinc-50 border border-zinc-100 p-3 text-xs">
              <strong>Example (real service):</strong> {ruleExample.name} at KES {formatMoney(ruleExample.base)} × {ruleExample.rate}% = <strong>KES {formatMoney(ruleExample.commission)}</strong> commission for the attendant who washed that vehicle.
            </p>
          ) : (
            <p className="rounded-lg bg-amber-50 border border-amber-100 p-3 text-xs text-amber-800">
              No priced service with a commission rate was found to build an example. Set service prices and commission % in Car Wash Services.
            </p>
          )}
          <p className="text-xs text-zinc-500">Source of truth: <code>carwash_commission_ledger</code> (deduped by unique key). Job snapshots are shown for sales/reconciliation only and are never double-counted.</p>
        </CardContent>
      </Card>

      {(breakdown.duplicateJobOrders.length > 0 || breakdown.missingPriceServices.length > 0 || breakdown.stuckJobs.length > 0 || breakdown.reconciliation.mismatch || breakdown.pendingReviewCount > 0) && (
        <div className="space-y-2">
          {breakdown.reconciliation.mismatch && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5" /> Reconciliation mismatch: ledger net KES {formatMoney(breakdown.reconciliation.ledgerNet)} vs job snapshots KES {formatMoney(breakdown.reconciliation.jobsNet)}. Review before paying commissions.
            </div>
          )}
          {breakdown.duplicateJobOrders.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Duplicate job warning (not double-counted):</strong> {breakdown.duplicateJobOrders.slice(0, 8).map(d => `${d.orderId} (${d.count} jobs)`).join(', ')}{breakdown.duplicateJobOrders.length > 8 ? ` +${breakdown.duplicateJobOrders.length - 8} more` : ''}.
            </div>
          )}
          {breakdown.missingPriceServices.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Price missing — commission cannot be calculated:</strong> {breakdown.missingPriceServices.map(s => s.name || s.id).join(', ')}.
            </div>
          )}
          {breakdown.stuckJobs.length > 0 && (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700">
              <strong>Needs review (stuck &gt; 7 days, not counted):</strong> {breakdown.stuckJobs.length} job(s) still QUEUED/IN_PROGRESS.
            </div>
          )}
          {breakdown.pendingReviewCount > 0 && (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700">
              <strong>Pending review ledger entries:</strong> {breakdown.pendingReviewCount} (not counted as earned).
            </div>
          )}
        </div>
      )}

      <Card className="border-zinc-100">
        <CardHeader className="border-b border-zinc-100 py-4 flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-black uppercase tracking-widest">Per-attendant commissions (ledger)</CardTitle>
            <p className="text-[10px] text-zinc-500 mt-1">Vehicles = distinct paid tickets with a posted commission entry. Totals equal the sum of rows.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={exportCsv}><Download className="h-3.5 w-3.5" /> Export CSV</Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Attendant</TableHead>
                  <TableHead className="text-right">Vehicles</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Earned</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Unpaid</TableHead>
                  <TableHead className="text-right">Avg/vehicle</TableHead>
                  <TableHead className="text-right pr-5">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {breakdown.perAttendant.length === 0 && (
                  <TableRow><TableCell colSpan={8} className="py-8 text-center text-sm text-zinc-400">No posted commission ledger entries found.</TableCell></TableRow>
                )}
                {breakdown.perAttendant.map((a) => (
                  <TableRow key={a.attendantId} className={selectedAttendant === a.attendantId ? 'bg-primary/5' : ''} onClick={() => setSelectedAttendant(a.attendantId === selectedAttendant ? 'all' : a.attendantId)}>
                    <TableCell className="pl-5 font-semibold cursor-pointer">{a.attendantName}</TableCell>
                    <TableCell className="text-right">{a.vehicles}</TableCell>
                    <TableCell className="text-right">KES {formatMoney(a.salesValue)}</TableCell>
                    <TableCell className="text-right font-bold">KES {formatMoney(a.earned)}</TableCell>
                    <TableCell className="text-right text-emerald-700">KES {formatMoney(a.paid)}</TableCell>
                    <TableCell className="text-right text-amber-700">KES {formatMoney(a.unpaid)}</TableCell>
                    <TableCell className="text-right">KES {formatMoney(a.averagePerVehicle)}</TableCell>
                    <TableCell className="text-right pr-5">
                      {canPayout ? (
                        <Button type="button" size="sm" variant="outline" disabled={marking === a.attendantId || a.unpaid <= 0} onClick={(e) => { e.stopPropagation(); void markPaid(a.attendantId, a.attendantName, a.unpaid); }}>
                          {marking === a.attendantId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Mark paid'}
                        </Button>
                      ) : <span className="text-[10px] text-zinc-400">—</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="border-t border-zinc-100 p-3 text-xs text-zinc-600 flex flex-wrap gap-4">
            <span><strong>Totals:</strong> earned KES {formatMoney(breakdown.totals.earned)}</span>
            <span>paid KES {formatMoney(breakdown.totals.paid)}</span>
            <span>unpaid KES {formatMoney(breakdown.totals.unpaid)}</span>
            <span>vehicles {breakdown.totals.vehicles}</span>
            {selectedAttendant !== 'all' && <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={() => setSelectedAttendant('all')}>Show all attendants</Button>}
          </div>
        </CardContent>
      </Card>

      <Card className="border-zinc-100">
        <CardHeader className="border-b border-zinc-100 py-4">
          <CardTitle className="text-sm font-black uppercase tracking-widest">Per-vehicle commission drill-down</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Date</TableHead>
                  <TableHead>Attendant</TableHead>
                  <TableHead>Plate</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead className="text-right">Service price</TableHead>
                  <TableHead className="text-right">Rate %</TableHead>
                  <TableHead className="text-right">Commission</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5">Ticket</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.length === 0 && (
                  <TableRow><TableCell colSpan={9} className="py-8 text-center text-sm text-zinc-400">No commission rows for the selected filter.</TableCell></TableRow>
                )}
                {visibleRows.map((r, i) => (
                  <TableRow key={`${r.ticketId}-${r.attendantId}-${i}`}>
                    <TableCell className="pl-5 text-xs">{r.date ? new Date(r.date).toLocaleString() : '—'}</TableCell>
                    <TableCell className="text-xs">{r.attendantName}</TableCell>
                    <TableCell className="font-mono text-xs">{r.plate || '—'}</TableCell>
                    <TableCell className="text-xs">{r.serviceName}</TableCell>
                    <TableCell className="text-right text-xs">KES {formatMoney(r.servicePrice)}</TableCell>
                    <TableCell className="text-right text-xs">{r.rate == null ? '—' : `${r.rate}%`}</TableCell>
                    <TableCell className="text-right text-xs font-semibold">KES {formatMoney(r.amount)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={r.commissionStatus === 'reversed' ? 'border-red-200 text-red-700' : r.commissionStatus === 'pending' ? 'border-amber-200 text-amber-700' : 'border-emerald-200 text-emerald-700'}>
                        {r.commissionStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="pr-5 font-mono text-[10px] text-zinc-400">{r.ticketId.slice(0, 8)}…</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
