import fs from 'node:fs';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local' });

const apply = process.argv.includes('--apply');
const migrationPath = process.argv.find((arg) => arg.endsWith('.sql'))
  || 'supabase/migrations/20261206000016_complete_inventory_source_import.sql';
const sql = fs.readFileSync(migrationPath, 'utf8');
const connectionString = process.env.DATABASE_URL_MIGRATIONS || process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL_MIGRATIONS or DATABASE_URL is required.');

const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10000 });

async function report() {
  const { rows } = await client.query(`
    SELECT r.source_unit, r.record_type, r.outcome, count(*)::int AS source_records,
      count(*) FILTER (WHERE
        (r.target_table = 'inventory' AND (
          i.id IS NULL OR i.unit IS DISTINCT FROM r.source_unit
          OR i.name IS DISTINCT FROM r.source_name
          OR i.category IS DISTINCT FROM r.source_category
          OR i.price IS DISTINCT FROM r.source_sale_price
          OR i.cost_price IS DISTINCT FROM r.source_cost_price
          OR i.min_stock IS DISTINCT FROM r.source_min_stock
          OR i.barcode IS DISTINCT FROM r.source_barcode
          OR i.source_external_id IS DISTINCT FROM r.source_id
          OR i.stock_level IS DISTINCT FROM r.imported_stock
        )) OR
        (r.target_table = 'carwash_services' AND (
          c.id IS NULL OR c.name IS DISTINCT FROM r.source_name
          OR c.category IS DISTINCT FROM r.source_category
          OR c.price IS DISTINCT FROM r.source_sale_price
          OR c.source_id IS DISTINCT FROM r.source_id
          OR c.source_stock_level IS DISTINCT FROM r.source_stock_level
          OR c.source_cost_price IS DISTINCT FROM r.source_cost_price
          OR c.source_min_stock IS DISTINCT FROM r.source_min_stock
          OR c.track_stock IS DISTINCT FROM false
        ))
      )::int AS mismatched_records
    FROM public.inventory_import_reconciliation r
    LEFT JOIN public.inventory i ON r.target_table = 'inventory' AND i.id = r.target_id
    LEFT JOIN public.carwash_services c ON r.target_table = 'carwash_services' AND c.id = r.target_id
    GROUP BY r.source_unit, r.record_type, r.outcome
    ORDER BY r.source_unit, r.outcome
  `);
  const { rows: totals } = await client.query(`
    SELECT count(*)::int AS source_records,
      count(DISTINCT source_ref)::int AS distinct_source_refs,
      (SELECT count(*)::int FROM public.inventory WHERE unit = 'LOUNGE') AS lounge_inventory_rows,
      (SELECT count(*)::int FROM public.inventory WHERE unit = 'STORE') AS store_inventory_rows,
      (SELECT count(*)::int FROM public.carwash_services WHERE source_ref IS NOT NULL) AS carwash_pdf_services,
      coalesce((SELECT sum(stock_level) FROM public.inventory WHERE unit IN ('LOUNGE', 'STORE')), 0)::numeric AS product_stock_sum
    FROM public.inventory_import_reconciliation
  `);
  return { rows, totals: totals[0] };
}

async function runMigration() {
  await client.query(sql);
}

try {
  await client.connect();
  await client.query('BEGIN');
  await runMigration();
  const first = await report();
  if (Number(first.totals.source_records) !== 525 || Number(first.totals.distinct_source_refs) !== 525) {
    throw new Error(`Expected 525 unique source records, found ${first.totals.source_records}.`);
  }
  if (first.rows.some((row) => Number(row.mismatched_records) !== 0)) {
    throw new Error('Database reconciliation found records that do not match the source PDFs.');
  }

  if (!apply) {
    const { rows: editedProducts } = await client.query(`
      UPDATE public.inventory SET price = price + 1, stock_level = stock_level + 1
      WHERE id = (
        SELECT target_id FROM public.inventory_import_reconciliation
        WHERE target_table = 'inventory' AND source_unit = 'LOUNGE'
        ORDER BY source_id LIMIT 1
      )
      RETURNING id, price, stock_level
    `);
    const { rows: editedServices } = await client.query(`
      UPDATE public.carwash_services SET price = price + 1
      WHERE id = (
        SELECT target_id FROM public.inventory_import_reconciliation
        WHERE target_table = 'carwash_services'
        ORDER BY source_id LIMIT 1
      )
      RETURNING id, price
    `);
    if (!editedProducts[0] || !editedServices[0]) {
      throw new Error('Could not set up repeat-import preservation checks.');
    }
    await client.query('DROP TABLE IF EXISTS pg_temp.ua_inventory_first_import');
    await client.query('DROP TABLE IF EXISTS pg_temp.ua_inventory_source_map');
    await client.query('DROP TABLE IF EXISTS pg_temp.ua_inventory_source_stage');
    await runMigration();
    const repeated = await report();
    const { rows: productsAfterRepeat } = await client.query(
      'select id, price, stock_level from public.inventory where id = $1', [editedProducts[0].id]
    );
    const { rows: servicesAfterRepeat } = await client.query(
      'select id, price from public.carwash_services where id = $1', [editedServices[0].id]
    );
    const summarize = (items) => items.map(({ source_unit, record_type, outcome, source_records }) =>
      ({ source_unit, record_type, outcome, source_records }));
    if (JSON.stringify(summarize(first.rows)) !== JSON.stringify(summarize(repeated.rows))
      || Number(first.totals.source_records) !== Number(repeated.totals.source_records)
      || Number(productsAfterRepeat[0]?.price) !== Number(editedProducts[0].price)
      || Number(productsAfterRepeat[0]?.stock_level) !== Number(editedProducts[0].stock_level)
      || Number(servicesAfterRepeat[0]?.price) !== Number(editedServices[0].price)) {
      throw new Error('Repeat import changed existing records or duplicated source rows.');
    }
    await client.query('ROLLBACK');
    console.log('DRY RUN PASSED: 525 source records reconciled; repeat import preserved later product prices, stock edits, and service prices without duplicates. Database transaction rolled back.');
    console.log(JSON.stringify(first, null, 2));
  } else {
    await client.query('COMMIT');
    console.log('IMPORT APPLIED AND VERIFIED.');
    console.log(JSON.stringify(first, null, 2));
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end().catch(() => {});
}
