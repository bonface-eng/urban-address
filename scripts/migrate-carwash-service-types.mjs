import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env') });
dotenv.config({ path: path.join(root, '.env.local') });

const TABLES = ['carwash_services', 'inventory'];

/** @param {Array<Record<string, unknown>>} rows @returns {Array<Record<string, unknown>>} */
export function findCarpetCandidates(rows) {
  return rows.filter((row) => /carpet|rug|mats?\b/i.test(`${String(row.name || '')} ${String(row.category || '')}`));
}

/** @param {Array<Record<string, unknown>>} rows */
export function planCarpetClassification(rows) {
  const candidates = findCarpetCandidates(rows);
  return {
    candidates,
    changes: candidates.filter((row) => (row.service_type ?? row.serviceType ?? 'vehicle') !== 'carpet'),
  };
}

function makeClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env or .env.local.');
  }
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

async function loadCandidates(client) {
  const rows = [];
  for (const table of TABLES) {
    let query = client.from(table).select('*');
    if (table === 'inventory') query = query.eq('unit', 'CARWASH');
    const { data, error } = await query.order('name', { ascending: true });
    if (error) throw new Error(`Could not read ${table}: ${error.message}`);
    rows.push(...(data || []).map((row) => ({ ...row, _table: table })));
  }
  return planCarpetClassification(rows);
}

async function writeBackup(changes) {
  const backupDir = path.join(root, 'migration-output');
  await fs.mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `carwash-service-type-backup-${stamp}.json`);
  const affected = changes.map(({ _table, ...row }) => ({ table: _table, row }));
  await fs.writeFile(backupPath, `${JSON.stringify({ createdAt: new Date().toISOString(), records: affected }, null, 2)}\n`, { flag: 'wx' });
  return backupPath;
}

async function restoreBackup(client, backupPath) {
  const backup = JSON.parse(await fs.readFile(backupPath, 'utf8'));
  if (!Array.isArray(backup.records)) throw new Error('Backup file has no records array.');
  for (const entry of backup.records) {
    if (!TABLES.includes(entry.table) || !entry.row?.id) throw new Error('Backup contains an invalid table or record id.');
    const originalType = entry.row.service_type ?? entry.row.serviceType ?? 'vehicle';
    const { error } = await client.from(entry.table).update({ service_type: originalType }).eq('id', entry.row.id);
    if (error) throw new Error(`Could not restore ${entry.table}/${entry.row.id}: ${error.message}`);
  }
  console.log(`Restored service types for ${backup.records.length} records from ${path.relative(root, backupPath)}.`);
}

async function main() {
  const client = makeClient();
  const restoreArg = process.argv.find((arg) => arg.startsWith('--restore='));
  if (restoreArg) {
    await restoreBackup(client, path.resolve(root, restoreArg.slice('--restore='.length)));
    return;
  }

  const plan = await loadCandidates(client);
  console.log(`Carpet candidates found: ${plan.candidates.length}; not-yet-classified: ${plan.changes.length}.`);
  for (const row of plan.candidates) {
    console.log(`${row._table}\t${row.id}\t${row.name}\t${row.category}\t${row.service_type || 'vehicle (default)'}`);
  }

  if (!process.argv.includes('--apply-reviewed-carpet-candidates')) {
    console.log('\nDRY RUN ONLY. No records were changed. Review this list before using --apply-reviewed-carpet-candidates.');
    return;
  }

  if (plan.changes.length === 0) {
    console.log('All candidate records are already classified as carpet. No changes needed.');
    return;
  }

  const backupPath = await writeBackup(plan.changes);
  console.log(`Backup exported before updates: ${path.relative(root, backupPath)}`);
  for (const row of plan.changes) {
    const { error } = await client.from(row._table).update({ service_type: 'carpet' }).eq('id', row.id);
    if (error) {
      throw new Error(`Update stopped at ${row._table}/${row.id}. Restore from ${path.relative(root, backupPath)} if needed. ${error.message}`);
    }
  }
  console.log(`Classified ${plan.changes.length} reviewed carpet candidates. Backup: ${path.relative(root, backupPath)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Carwash service-type migration failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    process.exitCode = 1;
  });
}
