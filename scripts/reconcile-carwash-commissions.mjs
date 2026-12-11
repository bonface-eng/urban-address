#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Client } = pg;
const args = new Set(process.argv.slice(2));
const applying = args.has('--apply');
const rollingBack = args.has('--rollback');
const ratesFlag = process.argv.indexOf('--rates-file');
const ratesPath = ratesFlag >= 0 ? process.argv[ratesFlag + 1] : null;
const outDir = path.resolve(process.cwd());
const version = 'reviewed-v1';

if (applying && rollingBack) throw new Error('Choose either --apply or --rollback.');
if ((applying || rollingBack) && process.env.CARWASH_COMMISSION_APPLY_CONFIRM !== 'APPLY_REVIEWED_CARWASH_ADJUSTMENTS') {
  throw new Error('Write mode requires CARWASH_COMMISSION_APPLY_CONFIRM=APPLY_REVIEWED_CARWASH_ADJUSTMENTS.');
}
if ((applying || rollingBack) && !ratesPath) throw new Error('Write mode requires --rates-file with reviewed historical rate evidence.');
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the intended Supabase Postgres connection. No .env file is read.');

const rateEvidence = ratesPath ? JSON.parse(fs.readFileSync(path.resolve(ratesPath), 'utf8')) : [];
if (!Array.isArray(rateEvidence)) throw new Error('Rates file must be a JSON array.');
const evidenceByKey = new Map(rateEvidence.map(row => [`${row.ticket_id}|${row.product_id}`, row]));
const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false } });
const esc = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
const money = value => Math.round((Number(value) || 0) * 100) / 100;
const toCents = value => Math.round((Number(value) || 0) * 100);
const fromCents = value => value / 100;

try {
  await client.connect();
  const { rows: orders } = await client.query(`
    SELECT o.id, o.total, o.items, o.attendant_id, o.attendant_name,
           GREATEST(COALESCE(o.refunded_amount,0), COALESCE(o.refund_total,0),0) AS refunded_amount,
           (upper(COALESCE(o.status,'')) IN ('REFUNDED','CANCELLED')
             OR upper(COALESCE(o.payment_status,'')) = 'REFUNDED') AS fully_refunded,
           upper(COALESCE(p.role,'')) = 'ATTENDANT' AS valid_attendant
      FROM public.orders o
      LEFT JOIN public.profiles p ON p.uid = o.attendant_id
     WHERE upper(COALESCE(o.type, '')) = 'CARWASH'
       AND (upper(COALESCE(o.status, '')) IN ('PAID','PARTIALLY_REFUNDED','REFUNDED','CANCELLED')
         OR upper(COALESCE(o.payment_status, '')) IN ('PAID','PARTIALLY_REFUNDED','REFUNDED','CANCELLED'))
     ORDER BY o.timestamp_ms, o.id`);
  const { rows: existing } = await client.query(`
    SELECT ticket_id, line_item_id, entry_type, status,
           sum(commission_amount) AS amount
      FROM public.carwash_commission_ledger
     GROUP BY ticket_id, line_item_id, entry_type, status`);
  const { rows: jobs } = await client.query(`
    SELECT order_id, count(*)::int AS job_count
      FROM public.carwash_jobs WHERE order_id IS NOT NULL
     GROUP BY order_id HAVING count(*) > 1`);
  const jobDuplicates = new Map(jobs.map(row => [row.order_id, row.job_count]));
  const posted = new Map();
  const reversals = new Map();
  for (const row of existing) {
    if (row.status !== 'POSTED') continue;
    const target = row.entry_type === 'REVERSAL' ? reversals : posted;
    const key = `${row.ticket_id}|${row.line_item_id}`;
    target.set(key, (target.get(key) || 0) + toCents(row.amount));
  }
  const proposals = [];
  for (const order of orders) {
    const items = Array.isArray(order.items) ? order.items : [];
    const subtotalCents = items.reduce((sum, item) => sum + Math.max(0, Math.round(toCents(item.price) * Number(item.quantity ?? 1))), 0);
    const paidCents = Math.min(Math.max(toCents(order.total), 0), subtotalCents);
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const key = `${order.id}|${item.productId || ''}`;
      const evidence = evidenceByKey.get(key);
      const lineId = `${order.id}:${index}`;
      const lineGrossCents = Math.max(0, Math.round(toCents(item.price) * Number(item.quantity ?? 1)));
      const lineBaseCents = subtotalCents > 0 ? Math.round(lineGrossCents * paidCents / subtotalCents) : 0;
      const lineBase = fromCents(lineBaseCents);
      const refundRatio = order.fully_refunded ? 1 : order.total > 0
        ? Math.min(1, Math.max(0, Number(order.refunded_amount) / Number(order.total))) : 0;
      const expectedCents = evidence ? Math.round(lineBaseCents * Math.max(0, Math.min(100, Number(evidence.rate))) / 100 * (1 - refundRatio)) : null;
      const already = fromCents((posted.get(`${order.id}|${lineId}`) || 0) + (reversals.get(`${order.id}|${lineId}`) || 0));
      const delta = expectedCents === null ? null : fromCents(expectedCents - toCents(already));
      const evidenceValid = evidence && evidence.evidence && evidence.approved_by
        && Number.isFinite(Number(evidence.rate)) && Number(evidence.rate) >= 0 && Number(evidence.rate) <= 100;
      const classification = !evidenceValid || !order.valid_attendant
        ? 'REVIEW_REQUIRED'
        : delta === 0 ? 'CORRECT' : already === 0 ? 'MISSING' : 'INCORRECT_AMOUNT';
      proposals.push({
        ticket_id: order.id, line_item_id: lineId, product_id: item.productId || '', service: item.name || '',
        attendant_id: order.attendant_id || '', attendant_name: order.attendant_name || '', base_amount: lineBase,
        rate: evidence ? Number(evidence.rate) : '', expected_commission: expectedCents === null ? '' : fromCents(expectedCents), recorded_net: money(already),
        adjustment: delta ?? '', classification, duplicate_job_count: jobDuplicates.get(order.id) || 0,
        evidence: evidence?.evidence || '', approved_by: evidence?.approved_by || '',
      });
    }
  }

  const headers = ['ticket_id','line_item_id','product_id','service','attendant_id','attendant_name','base_amount','rate','expected_commission','recorded_net','adjustment','classification','duplicate_job_count','evidence','approved_by'];
  fs.writeFileSync(path.join(outDir, 'carwash-commission-reconciliation.csv'), [headers.join(','), ...proposals.map(row => headers.map(key => esc(row[key])).join(','))].join('\n') + '\n', 'utf8');
  const totals = new Map();
  for (const row of proposals) if (row.classification !== 'REVIEW_REQUIRED') totals.set(row.attendant_name || row.attendant_id, (totals.get(row.attendant_name || row.attendant_id) || 0) + Number(row.adjustment));
  const report = [
    '# Car Wash commission reconciliation', '',
    `Mode: ${applying ? 'APPLY (additive adjustments)' : rollingBack ? 'ROLLBACK (additive reversals)' : 'DRY RUN'}`,
    `Paid or refunded Car Wash orders reviewed: ${orders.length}`,
    `Service lines reviewed: ${proposals.length}`,
    `Duplicate-job orders reported (not changed): ${jobDuplicates.size}`,
    `Lines requiring policy evidence: ${proposals.filter(row => row.classification === 'REVIEW_REQUIRED').length}`,
    '', '## Proposed net adjustment by attendant', '',
    ...[...totals].map(([name, amount]) => `- ${name}: KES ${money(amount).toFixed(2)}`),
    '', 'See carwash-commission-reconciliation.csv for each line and its classification.',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'carwash-commission-reconciliation.md'), report + '\n', 'utf8');

  if (applying || rollingBack) {
    await client.query('BEGIN');
    for (const row of proposals) {
      if (row.classification === 'REVIEW_REQUIRED' || !Number.isFinite(Number(row.adjustment)) || (applying && Number(row.adjustment) === 0)) continue;
      const originalEvent = `reconcile:${version}:${row.line_item_id}:${Number(row.rate).toFixed(2)}`;
      if (rollingBack) {
        const { rows: prior } = await client.query(`SELECT id, commission_amount FROM public.carwash_commission_ledger WHERE ticket_id=$1 AND line_item_id=$2 AND entry_type='ADJUSTMENT' AND event_key=$3 AND status='POSTED'`, [row.ticket_id, row.line_item_id, originalEvent]);
        for (const entry of prior) {
          await client.query(`INSERT INTO public.carwash_commission_ledger (ticket_id,line_item_id,line_index,product_id,service_name,attendant_id,attendant_name,base_amount,rate,commission_amount,entry_type,event_key,status,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,'REVERSAL',$10,'POSTED','RECONCILIATION_ROLLBACK') ON CONFLICT DO NOTHING`, [row.ticket_id,row.line_item_id,Number(row.line_item_id.split(':').at(-1)),row.product_id,row.service,row.attendant_id||'Unassigned',row.attendant_name||'Unassigned',Number(row.rate),-Number(entry.commission_amount),`rollback:${entry.id}`]);
        }
      } else {
        await client.query(`INSERT INTO public.carwash_commission_ledger (ticket_id,line_item_id,line_index,product_id,service_name,attendant_id,attendant_name,base_amount,rate,commission_amount,entry_type,event_key,status,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ADJUSTMENT',$11,'POSTED','HISTORICAL_RECONCILIATION') ON CONFLICT DO NOTHING`, [row.ticket_id,row.line_item_id,Number(row.line_item_id.split(':').at(-1)),row.product_id,row.service,row.attendant_id||'Unassigned',row.attendant_name||'Unassigned',row.base_amount,Number(row.rate),Number(row.adjustment),originalEvent]);
        if (!evidence) continue;
      }
    }
    await client.query('COMMIT');
  }
  console.log(`${applying ? 'Applied' : rollingBack ? 'Reversed' : 'Reviewed'} ${proposals.length} service lines. Reports written to ${outDir}.`);
} catch (error) {
  try { await client.query('ROLLBACK'); } catch { /* no open transaction */ }
  throw error;
} finally {
  await client.end();
}
