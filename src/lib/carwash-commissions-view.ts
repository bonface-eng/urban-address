/**
 * Pure aggregation for the Attendant Performance / Commissions views.
 *
 * Money source of truth is carwash_commission_ledger (deduplicated by its
 * unique key). carwash_jobs snapshots are only used for sales value,
 * duplicate-job detection and reconciliation comparison — never summed as
 * commission themselves. This mirrors the DB trigger rule: commission =
 * (line amount scaled by LEAST(total paid, subtotal)/subtotal) x service
 * commission % (from carwash_services.commission, inventory fallback).
 */
import { sumMoney } from './money';

export interface LedgerEntryLike {
  id?: string | null;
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
}

export interface JobLike {
  id?: string | null;
  orderId?: string | null;
  attendantId?: string | null;
  attendantName?: string | null;
  plateNumber?: string | null;
  service?: string | null;
  price?: number | string | null;
  tip?: number | string | null;
  commission?: number | string | null;
  commissionReversedAmount?: number | string | null;
  commissionVerified?: boolean | null;
  status?: string | null;
  timestamp?: number | string | null;
}

export interface ServiceLike {
  id: string;
  name?: string | null;
  price?: number | string | null;
}

export interface PayoutLike {
  attendantId: string;
  amount: number | string;
}

export interface AttendantAccountLike {
  id?: string | null;
  uid?: string | null;
  displayName?: string | null;
  email?: string | null;
  status?: string | null;
  disabled?: boolean | null;
}

export interface CommissionRow {
  ticketId: string;
  date: string;
  plate: string;
  serviceName: string;
  servicePrice: number;
  rate: number | null;
  amount: number;
  jobStatus: string;
  commissionStatus: 'earned' | 'pending' | 'reversed';
}

export interface AttendantCommissionSummary {
  attendantId: string;
  attendantName: string;
  email?: string;
  accountStatus?: string;
  vehicles: number;
  salesValue: number;
  earned: number;
  paid: number;
  unpaid: number;
  averagePerVehicle: number;
  rows: CommissionRow[];
}

export interface CommissionBreakdown {
  perAttendant: AttendantCommissionSummary[];
  totals: { earned: number; paid: number; unpaid: number; vehicles: number; salesValue: number };
  duplicateJobOrders: Array<{ orderId: string; count: number; jobIds: string[] }>;
  stuckJobs: JobLike[];
  missingPriceServices: ServiceLike[];
  pendingReviewCount: number;
  reconciliation: { ledgerNet: number; jobsNet: number; mismatch: boolean };
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const toMs = (v: string | number | null | undefined): number => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function buildCommissionBreakdown(input: {
  ledger: LedgerEntryLike[];
  jobs: JobLike[];
  services: ServiceLike[];
  payouts?: PayoutLike[];
  attendants?: AttendantAccountLike[];
  ordersById?: Record<string, { plateNumber?: string | null }>;
  periodStart?: number;
  periodEnd?: number;
  now?: number;
}): CommissionBreakdown {
  const now = input.now ?? Date.now();
  const inPeriod = (ms: number) =>
    (input.periodStart == null || ms >= input.periodStart) &&
    (input.periodEnd == null || ms <= input.periodEnd);

  // Dedupe ledger by unique key (id preferred, else natural key).
  const seen = new Set<string>();
  const ledger: LedgerEntryLike[] = [];
  for (const e of input.ledger || []) {
    const key = e.id
      ? `id:${e.id}`
      : `${e.ticketId}|${e.lineItemId || ''}|${e.attendantId}|${e.entryType || ''}|${e.eventKey || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (inPeriod(toMs(e.createdAt))) ledger.push(e);
  }

  const posted = ledger.filter(e => String(e.status || '').toUpperCase() === 'POSTED');
  const pendingReviewCount = ledger.filter(e => String(e.status || '').toUpperCase() === 'PENDING_REVIEW').length;

  // Jobs: dedupe by order+service for sales value (duplicate jobs for one
  // order must never double-count revenue or commission).
  const jobKey = (j: JobLike) => `${j.orderId || j.id || ''}|${j.service || ''}`;
  const dedupedJobs: JobLike[] = [];
  const seenJobs = new Set<string>();
  for (const j of input.jobs || []) {
    const k = jobKey(j);
    if (seenJobs.has(k)) continue;
    seenJobs.add(k);
    dedupedJobs.push(j);
  }
  const completedJobsInPeriod = dedupedJobs.filter(j =>
    inPeriod(toMs(j.timestamp)) && String(j.status || '').toUpperCase() === 'COMPLETED'
  );
  // The commissionVerified flag is only for the legacy snapshot reconciliation
  // comparison. It must not hide completed work or sales from performance totals.
  const jobsInPeriod = completedJobsInPeriod.filter(j => j.commissionVerified === true);

  const jobPriceByOrderService = new Map<string, number>();
  for (const j of completedJobsInPeriod) jobPriceByOrderService.set(jobKey(j), num(j.price));

  const canonicalIdByAlias = new Map<string, string>();
  for (const account of input.attendants || []) {
    const canonicalId = String(account.id || account.uid || '').trim();
    if (!canonicalId) continue;
    canonicalIdByAlias.set(canonicalId, canonicalId);
    if (account.id) canonicalIdByAlias.set(String(account.id), canonicalId);
    if (account.uid) canonicalIdByAlias.set(String(account.uid), canonicalId);
  }
  const resolveAttendantId = (id: string) => canonicalIdByAlias.get(id) || id;

  const payoutsByAttendant = new Map<string, number>();
  for (const p of input.payouts || []) {
    const id = resolveAttendantId(p.attendantId);
    payoutsByAttendant.set(id, sumMoney([payoutsByAttendant.get(id) || 0, num(p.amount)]));
  }

  const byAttendant = new Map<string, AttendantCommissionSummary & { tickets: Set<string>; aliases: Set<string> }>();
  const ensure = (id: string, name: string) => {
    if (!id) return null;
    if (!byAttendant.has(id)) {
      byAttendant.set(id, { attendantId: id, attendantName: name || id, vehicles: 0, salesValue: 0, earned: 0, paid: 0, unpaid: 0, averagePerVehicle: 0, rows: [], tickets: new Set(), aliases: new Set([id]) });
    }
    return byAttendant.get(id)!;
  };

  // Seed every active attendant account so staff with no ledger entries still
  // appear with zero earned/paid/unpaid totals.
  for (const account of input.attendants || []) {
    const id = String(account.id || account.uid || '').trim();
    const att = ensure(id, String(account.displayName || id));
    if (!att) continue;
    if (account.id) att.aliases.add(String(account.id));
    if (account.uid) att.aliases.add(String(account.uid));
    att.email = String(account.email || '');
    att.accountStatus = account.disabled ? 'disabled' : String(account.status || 'active');
  }

  for (const e of posted) {
    const canonicalId = resolveAttendantId(e.attendantId);
    const att = ensure(canonicalId, e.attendantName || '');
    if (!att) continue;
    att.aliases.add(e.attendantId);
    if (!att.attendantName && e.attendantName) att.attendantName = e.attendantName;
    att.tickets.add(e.ticketId);
    att.earned = sumMoney([att.earned, num(e.commissionAmount)]);
    const jobPrice = jobPriceByOrderService.get(`${e.ticketId}|${e.serviceName || ''}`);
    att.rows.push({
      ticketId: e.ticketId,
      date: e.createdAt ? new Date(toMs(e.createdAt)).toISOString() : '',
      plate: input.ordersById?.[e.ticketId]?.plateNumber || '',
      serviceName: e.serviceName || 'Car Wash service',
      servicePrice: jobPrice ?? num(e.baseAmount),
      rate: e.rate === null || e.rate === undefined ? null : num(e.rate),
      amount: num(e.commissionAmount),
      jobStatus: 'COMPLETED',
      commissionStatus: String(e.entryType || '').toUpperCase() === 'REVERSAL' ? 'reversed' : 'earned',
    });
  }
  for (const e of ledger) {
    if (String(e.status || '').toUpperCase() !== 'PENDING_REVIEW') continue;
    const canonicalId = resolveAttendantId(e.attendantId);
    const att = ensure(canonicalId, e.attendantName || '');
    if (!att) continue;
    att.aliases.add(e.attendantId);
    att.rows.push({
      ticketId: e.ticketId,
      date: e.createdAt ? new Date(toMs(e.createdAt)).toISOString() : '',
      plate: input.ordersById?.[e.ticketId]?.plateNumber || '',
      serviceName: e.serviceName || 'Car Wash service',
      servicePrice: num(e.baseAmount),
      rate: e.rate === null || e.rate === undefined ? null : num(e.rate),
      amount: num(e.commissionAmount),
      jobStatus: 'PENDING',
      commissionStatus: 'pending',
    });
  }

  const perAttendant: AttendantCommissionSummary[] = [];
  for (const att of byAttendant.values()) {
    const sales = sumMoney(completedJobsInPeriod
      .filter(j => att.aliases.has(String(j.attendantId || '')) || String(j.attendantName || '').toLowerCase() === att.attendantName.toLowerCase())
      .map(j => num(j.price)));
    const paid = payoutsByAttendant.get(att.attendantId) || 0;
    att.vehicles = att.tickets.size;
    att.salesValue = sales;
    att.paid = paid;
    att.unpaid = sumMoney([att.earned, -paid]);
    att.averagePerVehicle = att.vehicles > 0 ? sumMoney([att.earned / att.vehicles]) : 0;
    att.rows.sort((a, b) => b.date.localeCompare(a.date));
    const { tickets: _tickets, aliases: _aliases, ...summary } = att;
    perAttendant.push(summary);
  }
  perAttendant.sort((a, b) => b.earned - a.earned || a.attendantName.localeCompare(b.attendantName));

  const totals = {
    earned: sumMoney(perAttendant.map(a => a.earned)),
    paid: sumMoney(perAttendant.map(a => a.paid)),
    unpaid: sumMoney(perAttendant.map(a => a.unpaid)),
    vehicles: perAttendant.reduce((s, a) => s + a.vehicles, 0),
    salesValue: sumMoney(perAttendant.map(a => a.salesValue)),
  };

  const jobsByOrder = new Map<string, JobLike[]>();
  for (const j of input.jobs || []) {
    if (!j.orderId) continue;
    if (!jobsByOrder.has(j.orderId)) jobsByOrder.set(j.orderId, []);
    jobsByOrder.get(j.orderId)!.push(j);
  }
  const duplicateJobOrders = [...jobsByOrder.entries()]
    .filter(([, js]) => js.length > 1)
    .map(([orderId, js]) => ({ orderId, count: js.length, jobIds: js.map(j => String(j.id || '')) }))
    .sort((a, b) => b.count - a.count);

  const stuckJobs = (input.jobs || []).filter(j =>
    ['QUEUED', 'IN_PROGRESS'].includes(String(j.status || '').toUpperCase()) &&
    toMs(j.timestamp) > 0 &&
    now - toMs(j.timestamp) > 7 * 24 * 60 * 60 * 1000);

  const missingPriceServices = (input.services || []).filter(s => !(num(s.price) > 0));

  const ledgerNet = sumMoney(posted.map(e => num(e.commissionAmount)));
  const jobsNet = sumMoney(jobsInPeriod.map(j => Math.max(0, num(j.commission) - num(j.commissionReversedAmount))));

  return {
    perAttendant,
    totals,
    duplicateJobOrders,
    stuckJobs,
    missingPriceServices,
    pendingReviewCount,
    reconciliation: { ledgerNet, jobsNet, mismatch: Math.abs(ledgerNet - jobsNet) > 0.01 },
  };
}
