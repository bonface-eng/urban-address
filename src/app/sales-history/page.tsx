'use client';

import { PageHeader } from '@/components/shared/page-layout';

import { useBusinessClock } from '@/hooks/use-business-clock';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  Download, 
  ShoppingBag,
  Coffee,
  CheckCircle2,
  XCircle,
  Clock,
  Receipt,
  Undo2,
  RefreshCcw,
  Banknote,
  Smartphone,
  Car,
  ShieldCheck,
  Trash2,
  ShieldAlert,
  Hash,
  Check,
  LayoutGrid,
  TrendingUp,
  ArrowUpRight,
  History,
  FileText,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  User,
  DollarSign,
  Percent,
  CreditCard,
  FileDown,
  AlertCircle,
  Package,
  Calculator,
  Terminal
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from '@/lib/utils';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
import { collection, query, orderBy, limit, doc, addDoc, writeBatch, increment, where, deleteDoc } from '@/lib/db';
import { Order, BusinessUnit } from '@/lib/types';
import { useProfile } from '@/hooks/use-profile';
import { useTerminal } from '@/hooks/use-terminal';
import { toast } from '@/hooks/use-toast';
import { ReceiptPreview } from '@/components/pos/receipt-preview';
import { CarwashCommissionEntry } from '@/lib/types';
import { sumMoney } from '@/lib/money';

type DatePreset = 'TODAY' | 'YESTERDAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'ALL_TIME' | 'CUSTOM';

export default function SalesHistoryPage() {
  const firestore = useDb();
  const { profile, isSuperAdmin, role } = useProfile();
  const { clientIp } = useTerminal();
  const [mounted, setMounted] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  
  const isAdmin = isSuperAdmin || role === 'ADMIN' || role === 'MANAGER' || role === 'SUPERVISOR';

  // Persistent Navigation State
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('uax_sales_active_tab') || 'audit';
    }
    return 'audit';
  });

  const [filterUnit, setFilterUnit] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('uax_sales_filter_unit') || 'ALL';
    }
    return 'ALL';
  });
  const [filterDepartment, setFilterDepartment] = useState<'ALL' | 'STORE' | 'AUTO_ACCESSORIES'>(() => {
    if (typeof window === 'undefined') return 'ALL';
    const saved = localStorage.getItem('uax_sales_filter_department');
    return saved === 'STORE' || saved === 'AUTO_ACCESSORIES' ? saved : 'ALL';
  });

  const [datePreset, setDatePreset] = useState<DatePreset>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('uax_sales_date_preset') as DatePreset | null;
      const allowed: DatePreset[] = ['TODAY', 'YESTERDAY', 'THIS_WEEK', 'THIS_MONTH', 'ALL_TIME', 'CUSTOM'];
      if (saved && allowed.includes(saved)) return saved;
    }
    return 'ALL_TIME';
  });

  const [dateFrom, setDateFrom] = useState(() => typeof window !== 'undefined' ? localStorage.getItem('uax_sales_date_from') || '' : '');
  const [dateTo, setDateTo] = useState(() => typeof window !== 'undefined' ? localStorage.getItem('uax_sales_date_to') || '' : '');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const { startOfToday, startOfMonth, dayOfWeek } = useBusinessClock();
  const itemsPerPage = 12;

  // Preview State
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [filterAttendantId, setFilterAttendantId] = useState('ALL');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) {
      localStorage.setItem('uax_sales_active_tab', activeTab);
      localStorage.setItem('uax_sales_filter_unit', filterUnit);
      localStorage.setItem('uax_sales_filter_department', filterDepartment);
      localStorage.setItem('uax_sales_date_preset', datePreset);
      localStorage.setItem('uax_sales_date_from', dateFrom);
      localStorage.setItem('uax_sales_date_to', dateTo);
    }
  }, [activeTab, filterUnit, filterDepartment, datePreset, dateFrom, dateTo, mounted]);

  const [refreshTick, setRefreshTick] = useState(0);
  const ordersQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'orders'), orderBy('timestamp', 'desc'));
  }, [firestore, refreshTick]);

  const { data: orders, loading, error: ordersError } = useCollection<Order>(ordersQuery);

  const commissionsQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'carwash_commissions'), orderBy('createdAt', 'desc'));
  }, [firestore, filterUnit]);
  const { data: commissionEntries, loading: commissionsLoading, error: commissionsError } =
    useCollection<CarwashCommissionEntry>(commissionsQuery);

  const commissionEntriesByTicket = useMemo(() => {
    const grouped = new Map<string, CarwashCommissionEntry[]>();
    for (const entry of commissionEntries || []) {
      const current = grouped.get(entry.ticketId) || [];
      current.push(entry);
      grouped.set(entry.ticketId, current);
    }
    return grouped;
  }, [commissionEntries]);

  const attendantsWithCommissions = useMemo(() => {
    const attendants = new Map<string, string>();
    for (const entry of commissionEntries || []) {
      if (entry.attendantId && entry.attendantId !== 'Unassigned') {
        attendants.set(entry.attendantId, entry.attendantName || entry.attendantId);
      }
    }
    return [...attendants.entries()].map(([id, name]) => ({ id, name }));
  }, [commissionEntries]);

  const filteredOrders = useMemo(() => {
    if (!orders) return [];
    
    let baseList = orders;
    
    // Non-admins can see all business-wide transaction history across all departments.
    // Department filtering is available via the UI filter, not enforced by role.
    // Admins retain complete access across all departments.
    // Previously this filtered by assignedUnits which incorrectly restricted cross-department visibility.

    return baseList.filter(o => {
      // BACKLOG PRIVACY: Lounge and Store held bills should only appear in individual tabs not global.
      // If we are in the 'clearance' (Backlog) tab:
      if (activeTab === 'clearance') {
        if (o.status !== 'PENDING') return false;
        
        // Carwash backlog is global (Queue), but Lounge/Store are individual.
        if (o.type === 'LOUNGE' || o.type === 'STORE') {
          // If not Admin, you can ONLY see your own pending bills.
          if (!isAdmin && o.cashierId !== profile?.uid) return false;
        }
      } else {
        // Transaction History shows all states (pending/held, paid/completed, cancelled)
        // so held bills are visible in history and checkout updates remain traceable.
        if ((o.type === 'LOUNGE' || o.type === 'STORE') && o.status === 'PENDING') {
          if (!isAdmin && o.cashierId !== profile?.uid) return false;
        }
      }

      const matchesUnit = filterUnit === 'ALL' || o.type === filterUnit;
      if (!matchesUnit) return false;
      if (filterAttendantId !== 'ALL' && !commissionEntriesByTicket.get(o.id || '')?.some(
        entry => entry.attendantId === filterAttendantId && entry.status === 'POSTED'
      )) return false;
      if (filterUnit === 'STORE' && filterDepartment !== 'ALL' && o.department && o.department !== filterDepartment) return false;

      const matchesSearch = !searchTerm || 
        o.id?.toLowerCase().includes(searchTerm.toLowerCase()) || 
        o.plateNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.cashierName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        o.items?.some(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()));
      
      if (!matchesSearch) return false;

      if (datePreset === 'CUSTOM') {
        // Date inputs represent local calendar days; include the full end date.
        if (dateFrom) {
          const from = new Date(`${dateFrom}T00:00:00`).getTime();
          if (o.timestamp < from) return false;
        }
        if (dateTo) {
          const to = new Date(`${dateTo}T23:59:59.999`).getTime();
          if (o.timestamp > to) return false;
        }
        return true;
      }
      if (datePreset === 'TODAY') return o.timestamp >= startOfToday;
      if (datePreset === 'YESTERDAY') {
        const startOfYest = startOfToday - (24 * 60 * 60 * 1000);
        return o.timestamp >= startOfYest && o.timestamp < startOfToday;
      }
      if (datePreset === 'THIS_WEEK') {
        const startOfWeek = startOfToday - (dayOfWeek * 24 * 60 * 60 * 1000);
        return o.timestamp >= startOfWeek && o.timestamp < startOfToday + (24 * 60 * 60 * 1000);
      }
      if (datePreset === 'THIS_MONTH') return o.timestamp >= startOfMonth;

      return true;
    });
  }, [orders, searchTerm, filterUnit, filterDepartment, filterAttendantId, commissionEntriesByTicket, datePreset, dateFrom, dateTo, isSuperAdmin, role, profile, activeTab, isAdmin, startOfToday, startOfMonth, dayOfWeek]);

  const selectableFilteredOrders = filteredOrders.filter(order => order.status === 'PENDING' && Boolean(order.id));
  const allFilteredSelected = selectableFilteredOrders.length > 0 && selectableFilteredOrders.every(order => selectedOrderIds.includes(order.id!));

  useEffect(() => {
    setSelectedOrderIds([]);
  }, [activeTab, filterUnit, filterDepartment, searchTerm, datePreset, dateFrom, dateTo]);

  // Pagination Logic
  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);
  const paginatedOrders = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredOrders.slice(start, start + itemsPerPage);
  }, [filteredOrders, currentPage]);

  // KPI totals follow the same selected unit, date and search filters as the
  // transaction list, regardless of whether the Audit or Backlog tab is open.
  const metricOrders = useMemo(() => {
    if (!orders) return [];

    let baseList = orders;

    // Match the visibility rules used by the transaction list.
    // Non-admins can see all business-wide transaction history across all departments.
    // Department filtering is available via the UI filter, not enforced by role.
    // Admins retain complete access across all departments.
    // Previously this filtered by assignedUnits which incorrectly restricted cross-department visibility.

    return baseList.filter(order => {
      if (order.status === 'PENDING' && (order.type === 'LOUNGE' || order.type === 'STORE')) {
        if (!isAdmin && order.cashierId !== profile?.uid) return false;
      }

      if (filterUnit !== 'ALL' && order.type !== filterUnit) return false;
      if (filterAttendantId !== 'ALL' && !commissionEntriesByTicket.get(order.id || '')?.some(
        entry => entry.attendantId === filterAttendantId && entry.status === 'POSTED'
      )) return false;
      if (filterUnit === 'STORE' && filterDepartment !== 'ALL' && order.department && order.department !== filterDepartment) return false;

      const normalizedSearch = searchTerm.trim().toLowerCase();
      const matchesSearch = !normalizedSearch ||
        order.id?.toLowerCase().includes(normalizedSearch) ||
        order.plateNumber?.toLowerCase().includes(normalizedSearch) ||
        order.cashierName?.toLowerCase().includes(normalizedSearch) ||
        order.items?.some(item => item.name.toLowerCase().includes(normalizedSearch));

      if (!matchesSearch) return false;

      if (datePreset === 'CUSTOM') {
        if (dateFrom) {
          const from = new Date(`${dateFrom}T00:00:00`).getTime();
          if (order.timestamp < from) return false;
        }
        if (dateTo) {
          const to = new Date(`${dateTo}T23:59:59.999`).getTime();
          if (order.timestamp > to) return false;
        }
        return true;
      }

      if (datePreset === 'TODAY') return order.timestamp >= startOfToday;
      if (datePreset === 'YESTERDAY') {
        const startOfYesterday = startOfToday - (24 * 60 * 60 * 1000);
        return order.timestamp >= startOfYesterday && order.timestamp < startOfToday;
      }
      if (datePreset === 'THIS_WEEK') {
        const startOfWeek = startOfToday - (dayOfWeek * 24 * 60 * 60 * 1000);
        return order.timestamp >= startOfWeek && order.timestamp < startOfToday + (24 * 60 * 60 * 1000);
      }
      if (datePreset === 'THIS_MONTH') return order.timestamp >= startOfMonth;

      return true;
    });
  }, [orders, isSuperAdmin, role, profile, isAdmin, filterUnit, filterDepartment, filterAttendantId, commissionEntriesByTicket, searchTerm, datePreset, dateFrom, dateTo, startOfToday, startOfMonth, dayOfWeek]);

  const stats = useMemo(() => {
    const paid = metricOrders.filter(order => order.status === 'PAID');
    const pending = metricOrders.filter(order => order.status === 'PENDING');
    return {
      volume: sumMoney(paid.map(order => Number(order.total) || 0)),
      paidCount: paid.length,
      pendingVolume: sumMoney(pending.map(order => Number(order.total) || 0)),
      pendingCount: pending.length,
      commissionTotal: sumMoney(metricOrders
        .filter(order => order.type === 'CARWASH')
        .flatMap(order => (commissionEntriesByTicket.get(order.id || '') || [])
          .filter(entry => entry.status === 'POSTED')
          .map(entry => entry.commissionAmount))),
    };
  }, [metricOrders, commissionEntriesByTicket]);

  const commissionTotalsByAttendant = useMemo(() => {
    return attendantsWithCommissions.map(attendant => ({
      ...attendant,
      total: sumMoney(metricOrders
        .filter(order => order.type === 'CARWASH')
        .flatMap(order => (commissionEntriesByTicket.get(order.id || '') || [])
          .filter(entry => entry.status === 'POSTED' && entry.attendantId === attendant.id)
          .map(entry => entry.commissionAmount))),
    })).filter(attendant => attendant.total !== 0);
  }, [attendantsWithCommissions, metricOrders, commissionEntriesByTicket]);

  const handleClearOrder = async (order: Order) => {
    if (!firestore || !profile || !isAdmin) return;
    if (!confirm(`Cancel held bill UAX-${order.id?.slice(-8).toUpperCase()}? The transaction record will be preserved.`)) return;

    setIsProcessing(true);
    try {
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, 'orders', order.id!), { status: 'CANCELLED', cancelledAt: Date.now() });
      const auditRef = doc(collection(firestore, 'audit_logs'));
      batch.set(auditRef, {
        action: 'ADMIN_CANCEL_BILL',
        userId: profile.uid,
        details: `Admin cancelled held bill ${order.id}; the order record was preserved.`,
        timestamp: Date.now(),
        severity: 'WARNING'
      });
      await batch.commit();
      toast({ title: "Bill Cancelled" });
    } catch (err) {
      toast({ variant: "destructive", title: "Action Failed" });
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePurgeSelected = async () => {
    if (!firestore || !profile || !isAdmin || selectedOrderIds.length === 0) return;
    const selectedOrders = selectableFilteredOrders.filter(order => selectedOrderIds.includes(order.id!));
    if (selectedOrders.length === 0) return;
    if (!confirm(`Cancel ${selectedOrders.length} selected pending records? Their order history will be preserved.`)) return;

    setIsProcessing(true);
    let cancelledCount = 0;
    try {
      // Preserve all order rows; each chunk records a cancellation state change.
      for (let offset = 0; offset < selectedOrders.length; offset += 200) {
        const chunk = selectedOrders.slice(offset, offset + 200);
        const batch = writeBatch(firestore);
        chunk.forEach(order => {
          batch.update(doc(firestore, 'orders', order.id!), { status: 'CANCELLED', cancelledAt: Date.now() });
        });
        const auditRef = doc(collection(firestore, 'audit_logs'));
        batch.set(auditRef, {
          action: 'ADMIN_BULK_CANCEL_BACKLOG',
          userId: profile.uid,
          details: `Admin cancelled ${chunk.length} selected pending backlog records without deleting them: ${chunk.map(order => order.id).join(', ')}.`,
          timestamp: Date.now(),
          severity: 'CRITICAL'
        });
        await batch.commit();
        cancelledCount += chunk.length;
      }
      setSelectedOrderIds([]);
      setCurrentPage(1);
      toast({ title: "Selected records cancelled", description: `${cancelledCount} records preserved as cancelled.` });
    } catch (err) {
      toast({ variant: "destructive", title: "Cancellation incomplete", description: `${cancelledCount} records were cancelled before an error. Refresh and review the remaining backlog.` });
    } finally {
      setIsProcessing(false);
    }
  };

  if (!mounted) return null;

  return (
    <div className="space-y-6 pb-20 max-w-[1600px] mx-auto pt-4 px-2 ua-compact-page">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <PageHeader title="Sales History" breadcrumb={["Finance", "Sales History"]} className="mb-0" />
          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mt-1">Authorized transaction logs and clearance</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 ua-metric-strip">
        <KPIBox title="SALES VOLUME" value={`KES ${stats.volume.toLocaleString()}`} sub={`${stats.paidCount} PAID ORDERS`} icon={TrendingUp} />
        <KPIBox title="PENDING BACKLOG" value={`KES ${stats.pendingVolume.toLocaleString()}`} sub={`${stats.pendingCount} BILLS HELD`} icon={Clock} color="text-primary" />
        <KPIBox title="CARWASH COMMISSION" value={`KES ${stats.commissionTotal.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} sub={commissionsLoading ? 'LOADING LEDGER' : 'NET POSTED COMMISSION'} icon={Percent} color="text-green-700" />
        <KPIBox title="NODE STATUS" value="ONLINE" sub="STATION SYNC ACTIVE" icon={ShieldCheck} color="text-green-600" />
        <KPIBox title="TERMINAL ID" value={clientIp ? clientIp.slice(0, 12) : '0.0.0.0'} sub="NETWORK FOOTPRINT" icon={Terminal} />
      </div>

      <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
         <div className="flex gap-2 p-1.5 bg-white rounded-2xl border border-zinc-100 shadow-sm overflow-x-auto no-scrollbar w-full lg:w-auto">
            <UnitPill label="ALL" active={filterUnit === 'ALL'} onClick={() => { setFilterUnit('ALL'); setFilterAttendantId('ALL'); setCurrentPage(1); }} icon={LayoutGrid} />
            <UnitPill label="LOUNGE" active={filterUnit === 'LOUNGE'} onClick={() => { setFilterUnit('LOUNGE'); setFilterAttendantId('ALL'); setCurrentPage(1); }} icon={Coffee} />
            <UnitPill label="STORE" active={filterUnit === 'STORE'} onClick={() => { setFilterUnit('STORE'); setFilterAttendantId('ALL'); setCurrentPage(1); }} icon={ShoppingBag} />
            <UnitPill label="CARWASH" active={filterUnit === 'CARWASH'} onClick={() => { setFilterUnit('CARWASH'); setFilterAttendantId('ALL'); setCurrentPage(1); }} icon={Car} />
         </div>
         {filterUnit === 'STORE' && <div className="flex gap-2" role="group" aria-label="Store sales department">
           {(['ALL', 'STORE', 'AUTO_ACCESSORIES'] as const).map(department => <UnitPill key={department} label={department === 'ALL' ? 'ALL DEPARTMENTS' : department === 'STORE' ? 'STORE' : 'AUTO ACCESSORIES'} active={filterDepartment === department} onClick={() => { setFilterDepartment(department); setCurrentPage(1); }} icon={ShoppingBag} />)}
         </div>}
         <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <div className="flex gap-1.5 p-1.5 bg-white rounded-xl border border-zinc-100 shadow-sm overflow-x-auto no-scrollbar">
              {(['TODAY', 'YESTERDAY', 'THIS_WEEK', 'THIS_MONTH', 'ALL_TIME'] as DatePreset[]).map(p => (
                <DatePill key={p} label={p.replace('_', ' ')} active={datePreset === p} onClick={() => { setDatePreset(p); setDateFrom(''); setDateTo(''); setCurrentPage(1); }} />
              ))}
            </div>
            <div className="flex items-center gap-2 p-2 bg-white rounded-xl border border-zinc-100 shadow-sm">
              <div className="min-w-0 flex-1">
                <Label htmlFor="sales-date-from" className="block text-[8px] font-bold uppercase tracking-wider text-zinc-400 mb-1">From</Label>
                <Input id="sales-date-from" type="date" value={dateFrom} max={dateTo || undefined} onChange={e => { setDateFrom(e.target.value); setDatePreset('CUSTOM'); setCurrentPage(1); }} className="h-9 min-w-0 border-zinc-100 bg-zinc-50 text-xs" />
              </div>
              <div className="min-w-0 flex-1">
                <Label htmlFor="sales-date-to" className="block text-[8px] font-bold uppercase tracking-wider text-zinc-400 mb-1">To</Label>
                <Input id="sales-date-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={e => { setDateTo(e.target.value); setDatePreset('CUSTOM'); setCurrentPage(1); }} className="h-9 min-w-0 border-zinc-100 bg-zinc-50 text-xs" />
              </div>
              {(dateFrom || dateTo) && <Button type="button" variant="ghost" onClick={() => { setDateFrom(''); setDateTo(''); setDatePreset('ALL_TIME'); setCurrentPage(1); }} className="mt-4 h-9 px-2 text-[9px] font-bold uppercase text-zinc-500">Clear</Button>}
            </div>
         </div>
      </div>

      {filterUnit === 'CARWASH' && (
        <div className="grid gap-3 rounded-2xl border border-zinc-100 bg-white p-4 shadow-sm sm:grid-cols-[minmax(220px,1fr)_2fr] sm:items-center">
          <div className="space-y-2">
            <Label htmlFor="sales-attendant-filter" className="text-[9px] font-black uppercase tracking-widest text-zinc-400">Attendant</Label>
            <Select value={filterAttendantId} onValueChange={value => { setFilterAttendantId(value); setCurrentPage(1); }}>
              <SelectTrigger id="sales-attendant-filter" className="h-10 rounded-xl bg-zinc-50 text-xs"><SelectValue placeholder="All attendants" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All attendants</SelectItem>
                {attendantsWithCommissions.map(attendant => <SelectItem key={attendant.id} value={attendant.id}>{attendant.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            {commissionTotalsByAttendant.map(attendant => (
              <div key={attendant.id} className="rounded-xl bg-zinc-50 px-3 py-2">
                <p className="text-[9px] font-bold uppercase text-zinc-400">{attendant.name}</p>
                <p className="text-xs font-black text-zinc-900">KES {attendant.total.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              </div>
            ))}
            {!commissionsLoading && commissionTotalsByAttendant.length === 0 && !commissionsError && (
              <p className="self-center text-xs text-zinc-500">No posted commissions in this date range.</p>
            )}
            {commissionsError && <p role="status" className="self-center text-xs text-amber-700">Commission records are unavailable.</p>}
          </div>
        </div>
      )}

      <Card className="border-none shadow-mobile rounded-[2.5rem] overflow-hidden bg-white border border-zinc-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-8 border-b border-zinc-50">
           <div className="flex gap-8">
              <button onClick={() => { setActiveTab('audit'); setCurrentPage(1); }} className={cn("py-6 text-[10px] font-black uppercase tracking-widest border-b-4 transition-all", activeTab === 'audit' ? "text-zinc-900 border-zinc-900" : "text-zinc-300 border-transparent")}>Transaction History</button>
              <button onClick={() => { setActiveTab('clearance'); setCurrentPage(1); }} className={cn("py-6 text-[10px] font-black uppercase tracking-widest border-b-4 transition-all", activeTab === 'clearance' ? "text-zinc-900 border-zinc-900" : "text-zinc-300 border-transparent")}>Active Backlog</button>
           </div>
           
           <div className="flex items-center gap-4 py-4 sm:py-0">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-300" />
                <Input 
                  placeholder="Filter records..." 
                  value={searchTerm} 
                  onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                  className="h-10 pl-10 bg-zinc-50 border-none rounded-xl text-[10px] font-bold"
                />
              </div>
              <Button type="button" variant="outline" onClick={() => setRefreshTick(t => t + 1)} className="h-10 rounded-xl px-3 text-[9px] font-black uppercase gap-2" title="Refresh records">
                <RefreshCcw className={cn("w-3.5 h-3.5", loading && "animate-spin")} /> Refresh
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setSearchTerm(''); setFilterUnit('ALL'); setFilterDepartment('ALL'); setFilterAttendantId('ALL'); setDatePreset('ALL_TIME'); setDateFrom(''); setDateTo(''); setCurrentPage(1); }} className="h-10 rounded-xl px-3 text-[9px] font-black uppercase text-zinc-500" title="Reset all filters">
                Reset
              </Button>
              {activeTab === 'clearance' && isAdmin && (
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-400 whitespace-nowrap">{selectedOrderIds.length} selected</span>
                  <Button
                    onClick={handlePurgeSelected}
                    disabled={isProcessing || selectedOrderIds.length === 0}
                    className="h-10 px-4 bg-red-600 hover:bg-red-700 text-white font-black uppercase text-[9px] tracking-widest rounded-xl gap-2 transition-all active:scale-95"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Cancel selected
                  </Button>
                </div>
              )}
           </div>
        </div>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-zinc-50/50">
              <TableRow className="border-zinc-100">
                {activeTab === 'clearance' && isAdmin && (
                  <TableHead className="pl-5 h-16">
                    <input
                      type="checkbox"
                      aria-label="Select all filtered pending records"
                      checked={allFilteredSelected}
                      onChange={(event) => setSelectedOrderIds(event.target.checked ? selectableFilteredOrders.map(order => order.id!) : [])}
                      className="h-4 w-4 accent-red-600"
                    />
                  </TableHead>
                )}
                <TableHead className="pl-4 h-16 text-[10px] uppercase font-black text-zinc-400">Order Context</TableHead>
                <TableHead className="h-16 text-[10px] uppercase font-black text-zinc-400 text-center">Unit</TableHead>
                <TableHead className="h-16 text-[10px] uppercase font-black text-zinc-400 text-right">Revenue</TableHead>
                <TableHead className="h-16 text-[10px] uppercase font-black text-zinc-400 text-center">Status</TableHead>
                <TableHead className="pr-8 h-16 text-[10px] uppercase font-black text-zinc-400 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedOrders.map((order) => (
                <TableRow key={order.id} className="border-zinc-50 hover:bg-zinc-50/50 transition-colors">
                  {activeTab === 'clearance' && isAdmin && (
                    <TableCell className="pl-5 py-5">
                      <input
                        type="checkbox"
                        aria-label={`Select pending order ${order.id}`}
                        checked={selectedOrderIds.includes(order.id!)}
                        onChange={(event) => setSelectedOrderIds(current => event.target.checked ? [...current, order.id!] : current.filter(id => id !== order.id))}
                        className="h-4 w-4 accent-red-600"
                      />
                    </TableCell>
                  )}
                  <TableCell className="pl-4 py-5">
                    <div>
                      <p className="text-xs font-black uppercase text-zinc-900">UAX-{order.id?.slice(-8).toUpperCase()}</p>
                      <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest mt-1">By {order.cashierName || 'Staff'} • {new Date(order.timestamp).toLocaleString()}</p>
                      {order.type === 'CARWASH' && (
                        <CommissionDetails
                          entries={commissionEntriesByTicket.get(order.id || '') || []}
                          loading={commissionsLoading}
                          error={Boolean(commissionsError)}
                        />
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-center"><Badge variant="outline" className="text-[7px] font-black uppercase border-zinc-100">{order.type}</Badge></TableCell>
                  <TableCell className="text-right font-black">KES {order.total.toLocaleString()}</TableCell>
                  <TableCell className="text-center">
                    <Badge className={cn(
                      "text-[8px] font-black uppercase px-3 h-5 border-none",
                      order.status === 'PAID' ? "bg-green-50 text-green-600"
                        : order.status === 'CANCELLED' ? "bg-red-50 text-red-600"
                        : "bg-amber-50 text-amber-600"
                    )}>{order.status === 'PENDING' ? 'PENDING / HELD' : order.status}</Badge>
                  </TableCell>
                  <TableCell className="pr-8 text-right">
                    <div className="flex items-center justify-end gap-2">
                       <Button onClick={() => { setSelectedOrder(order); setIsPreviewOpen(true); }} variant="ghost" size="sm" className="h-9 px-4 rounded-xl text-[9px] font-black uppercase border border-zinc-100 bg-white">View</Button>
                       {activeTab === 'clearance' && isAdmin && (
                         <Button 
                           onClick={() => handleClearOrder(order)} 
                           disabled={isProcessing}
                           variant="ghost" 
                           size="icon" 
                           className="h-9 w-9 rounded-xl text-zinc-200 hover:text-red-500 hover:bg-red-50 transition-all"
                         >
                           <XCircle className="w-4 h-4" />
                         </Button>
                       )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {loading && !orders && (
                <TableRow><TableCell colSpan={activeTab === 'clearance' && isAdmin ? 6 : 5} className="py-20 text-center text-[10px] font-black uppercase text-zinc-400"><div className="flex items-center justify-center gap-2"><RefreshCcw className="w-4 h-4 animate-spin" /> Loading transaction records...</div></TableCell></TableRow>
              )}
              {!loading && ordersError && filteredOrders.length === 0 && (
                <TableRow><TableCell colSpan={activeTab === 'clearance' && isAdmin ? 6 : 5} className="py-16 text-center">
                  <div className="mx-auto max-w-md space-y-3">
                    <p className="text-[10px] font-black uppercase text-red-600">Could not load sales records</p>
                    <p className="text-xs text-zinc-500">{(ordersError as any)?.message || 'A database connection or permission error occurred. Historical records were not retrieved.'}</p>
                    <Button type="button" variant="outline" onClick={() => setRefreshTick(t => t + 1)} className="h-9 rounded-xl text-[10px] font-black uppercase">Retry</Button>
                  </div>
                </TableCell></TableRow>
              )}
              {!loading && !ordersError && filteredOrders.length === 0 && (
                <TableRow><TableCell colSpan={activeTab === 'clearance' && isAdmin ? 6 : 5} className="py-16 text-center">
                  <div className="mx-auto max-w-md space-y-3">
                    <p className="text-[10px] font-black uppercase text-zinc-500">{(orders?.length || 0) === 0 ? 'No sales records found' : 'No records match the selected filters'}</p>
                    <p className="text-xs text-zinc-400">{(orders?.length || 0) === 0 ? 'No authorized transaction records were returned from the database.' : 'Try changing the date range, business unit, department, or search. Existing records may be outside the current filter.'}</p>
                    {(orders?.length || 0) > 0 && (
                      <Button type="button" variant="outline" onClick={() => { setSearchTerm(''); setFilterUnit('ALL'); setFilterDepartment('ALL'); setFilterAttendantId('ALL'); setDatePreset('ALL_TIME'); setDateFrom(''); setDateTo(''); setCurrentPage(1); }} className="h-9 rounded-xl text-[10px] font-black uppercase">Reset filters</Button>
                    )}
                  </div>
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-8 py-4 bg-white border-t border-zinc-50">
               <p className="text-[10px] font-black uppercase text-zinc-400">Page {currentPage} of {totalPages}</p>
               <div className="flex gap-2">
                 <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} className="h-9 rounded-xl"><ChevronLeft className="w-4 h-4 mr-1" /> Prev</Button>
                 <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} className="h-9 rounded-xl">Next <ChevronRight className="w-4 h-4 ml-1" /></Button>
               </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent className="sm:max-w-md p-0 border-none bg-transparent shadow-none">
          <ReceiptPreview data={selectedOrder} onClose={() => setIsPreviewOpen(false)} className="w-full" />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CommissionDetails({
  entries,
  loading,
  error,
}: {
  entries: CarwashCommissionEntry[];
  loading: boolean;
  error: boolean;
}) {
  if (error) return <p className="mt-2 text-[9px] font-semibold text-amber-700">Commission ledger unavailable</p>;
  if (loading && entries.length === 0) return <p className="mt-2 text-[9px] text-zinc-400">Loading service commissions…</p>;
  if (entries.length === 0) return <p className="mt-2 text-[9px] text-zinc-400">No verified service commission</p>;

  const lines = new Map<string, CarwashCommissionEntry[]>();
  for (const entry of entries) {
    const current = lines.get(entry.lineItemId) || [];
    current.push(entry);
    lines.set(entry.lineItemId, current);
  }

  const ticketTotal = sumMoney(entries.filter(entry => entry.status === 'POSTED').map(entry => entry.commissionAmount));
  return (
    <div className="mt-2 space-y-1.5 border-l-2 border-green-200 pl-2">
      {[...lines.values()].map((lineEntries, index) => {
        const earned = lineEntries.find(entry => entry.entryType === 'EARNED');
        const net = sumMoney(lineEntries.filter(entry => entry.status === 'POSTED').map(entry => entry.commissionAmount));
        const needsReview = lineEntries.some(entry => entry.status === 'PENDING_REVIEW');
        const hasReversal = lineEntries.some(entry => entry.entryType === 'REVERSAL' && entry.status === 'POSTED');
        const status = needsReview ? 'REVIEW REQUIRED' : hasReversal && net === 0 ? 'REVERSED' : hasReversal ? 'ADJUSTED' : 'EARNED';
        return (
          <p key={earned?.lineItemId || lineEntries[0].id || index} className="text-[9px] leading-snug text-zinc-600">
            <span className="font-bold">{earned?.attendantName || lineEntries[0].attendantName}</span>
            <span> · {earned?.serviceName || lineEntries[0].serviceName}</span>
            {earned?.rate !== null && earned?.rate !== undefined && <span> · {earned.rate}%</span>}
            <span> · KES {net.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span className={cn('ml-1 font-bold', status === 'REVIEW REQUIRED' ? 'text-amber-700' : status === 'REVERSED' ? 'text-red-600' : 'text-green-700')}>({status})</span>
          </p>
        );
      })}
      <p className="text-[9px] font-black uppercase text-zinc-800">Ticket commission · KES {ticketTotal.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
    </div>
  );
}

function KPIBox({ title, value, sub, icon: Icon, color = "text-zinc-900" }: any) {
  return (
    <Card className="border-none shadow-sm rounded-[2rem] bg-white p-8 border border-zinc-100">
       <div className="flex items-center gap-3 mb-3">
          <Icon className={cn("w-5 h-5", color)} />
          <p className="text-[9px] font-black text-zinc-400 uppercase tracking-widest">{title}</p>
       </div>
       <h3 className={cn("text-3xl font-black font-headline leading-none", color)}>{value}</h3>
       <p className="text-[8px] font-bold text-zinc-300 uppercase tracking-widest mt-2">{sub}</p>
    </Card>
  );
}

function UnitPill({ label, active, onClick, icon: Icon }: any) {
  return (
    <button onClick={onClick} className={cn("h-11 px-6 rounded-xl flex items-center gap-2.5 transition-all text-[9px] font-black uppercase tracking-widest", active ? "bg-zinc-900 text-white" : "bg-transparent text-zinc-400 hover:text-zinc-900")}>
       <Icon className={cn("w-3.5 h-3.5", active ? "text-primary" : "text-zinc-200")} />
       {label}
    </button>
  );
}

function DatePill({ label, active, onClick }: any) {
  return (
    <button onClick={onClick} className={cn("h-11 px-6 rounded-xl transition-all text-[9px] font-black uppercase tracking-widest", active ? "bg-zinc-900 text-white" : "bg-transparent text-zinc-400 hover:text-zinc-900")}>
       {label}
    </button>
  );
}
