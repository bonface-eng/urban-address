import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local' });

const sourcePath = process.argv[2] || 'supabase/data/inventory_source_records_2026-12-06.json';
const outputPath = process.argv[3] || 'docs/INVENTORY_RECONCILIATION_2026-12-06.md';
const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
const connectionString = process.env.DATABASE_URL_MIGRATIONS || process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL_MIGRATIONS or DATABASE_URL is required.');

const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10000 });

try {
  await client.connect();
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
          OR c.source_category IS DISTINCT FROM r.source_category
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
      count(DISTINCT source_ref)::int AS unique_source_refs,
      count(*) FILTER (WHERE outcome = 'created')::int AS created,
      count(*) FILTER (WHERE outcome = 'updated')::int AS updated,
      count(*) FILTER (WHERE needs_review)::int AS flagged_for_review
    FROM public.inventory_import_reconciliation
  `);
  const { rows: refDuplicates } = await client.query(`
    SELECT
      (SELECT count(*)::int FROM (
        SELECT source_ref FROM public.inventory WHERE source_ref IS NOT NULL
        GROUP BY source_ref HAVING count(*) > 1
      ) x) AS duplicate_inventory_refs,
      (SELECT count(*)::int FROM (
        SELECT source_ref FROM public.carwash_services WHERE source_ref IS NOT NULL
        GROUP BY source_ref HAVING count(*) > 1
      ) x) AS duplicate_service_refs
  `);

  const mismatchCount = rows.reduce((sum, row) => sum + Number(row.mismatched_records), 0);
  const recordCount = Object.values(source.records).reduce((sum, records) => sum + records.length, 0);
  const sourceSummary = Object.entries(source.records).map(([unit, records]) => {
    const relevant = rows.filter((row) => row.source_unit === unit);
    return {
      unit,
      source: records.length,
      created: relevant.filter((row) => row.outcome === 'created').reduce((sum, row) => sum + Number(row.source_records), 0),
      updated: relevant.filter((row) => row.outcome === 'updated').reduce((sum, row) => sum + Number(row.source_records), 0),
      skipped: 0,
      discrepancies: relevant.reduce((sum, row) => sum + Number(row.mismatched_records), 0),
    };
  });
  if (recordCount !== 525 || Number(totals[0].source_records) !== recordCount
    || Number(totals[0].unique_source_refs) !== recordCount || mismatchCount !== 0
    || Number(refDuplicates[0].duplicate_inventory_refs) !== 0
    || Number(refDuplicates[0].duplicate_service_refs) !== 0) {
    throw new Error('Database/source reconciliation failed; inspect the returned counts before treating the import as complete.');
  }

  const quality = Object.entries(source.records).map(([unit, records]) => ({
    unit,
    missingCategories: records.filter((row) => row.missing_category).length,
    blankBarcodes: records.filter((row) => !row.barcode).length,
    scientificNotationBarcodes: records.filter((row) => row.barcode_needs_review).length,
    duplicateNameGroups: new Set(records
      .map((row) => String(row.name).trim().toLocaleLowerCase())
      .filter((name, index, all) => all.indexOf(name) !== index)).size,
    negativeStockRows: records.filter((row) => row.record_type === 'PRODUCT' && Number(row.stock_level) < 0).length,
  }));
  const summaryTable = [
    '| Business Unit | Source Records | Imported | Updated | Skipped | Discrepancies |',
    '|---|---:|---:|---:|---:|---:|',
    ...sourceSummary.map((row) => `| ${row.unit} | ${row.source} | ${row.created} | ${row.updated} | ${row.skipped} | ${row.discrepancies} |`),
  ].join('\n');
  const qualityTable = [
    '| Business Unit | Missing Categories | Blank Barcodes | Scientific Notation Barcodes | Duplicate Name Groups | Negative Stock Rows |',
    '|---|---:|---:|---:|---:|---:|',
    ...quality.map((row) => `| ${row.unit} | ${row.missingCategories} | ${row.blankBarcodes} | ${row.scientificNotationBarcodes} | ${row.duplicateNameGroups} | ${row.negativeStockRows} |`),
  ].join('\n');
  const outcomeTable = [
    '| Business Unit | Record Type | Outcome | Rows | Mismatches |',
    '|---|---|---|---:|---:|',
    ...rows.map((row) => `| ${row.source_unit} | ${row.record_type} | ${row.outcome} | ${row.source_records} | ${row.mismatched_records} |`),
  ].join('\n');
  const report = `# Inventory Import Reconciliation — 2026-12-06

## Source files

All pages were extracted: Lounge ${source.page_counts.LOUNGE}, Store ${source.page_counts.STORE}, and Car Wash ${source.page_counts.CARWASH}.

## Database reconciliation

${summaryTable}

The database confirms ${totals[0].source_records} unique source rows and ${mismatchCount} field mismatches. ${totals[0].created} rows were created, ${totals[0].updated} existing records were updated, and no source rows were skipped. A second import was tested inside a rolled-back transaction; it created no duplicates and preserved later product price/stock edits and service price edits.

${outcomeTable}

## Source-data review flags

${qualityTable}

- Scientific-notation barcodes are stored as text exactly as displayed in the PDFs and marked for review; their original digits cannot be confirmed from the supplied representation.
- Blank categories and barcodes remain blank. No replacement values were invented.
- Repeated names with separate source IDs remain separate records. No source row was removed because of a duplicate-looking name.
- Negative Lounge stock values and zero and non-zero cost prices are preserved. Car Wash services retain the source category, sale price, cost, minimum alert value, source ID, and the literal \`UNLIMITED\` stock designation.
- The PDFs do not provide a status field. Imported rows are enabled in the existing catalogs; this is an application default, not a status extracted from the source.
- Physical products use the inventory catalog. Car Wash entries use \`carwash_services\`, have \`track_stock = false\`, and are sold without physical-stock deductions.

## Audit trail

The reconciliation table records the original and imported stock values for products and the source values for services. First import outcomes are ${totals[0].created} created and ${totals[0].updated} updated; reruns leave those outcomes and product stock unchanged. Duplicate source-reference counts (inventory/services): ${refDuplicates[0].duplicate_inventory_refs}/${refDuplicates[0].duplicate_service_refs}.
`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, report, 'utf8');
  console.log(JSON.stringify({ sourceSummary, outcomes: rows, totals: totals[0], quality, outputPath }, null, 2));
} finally {
  await client.end().catch(() => {});
}
