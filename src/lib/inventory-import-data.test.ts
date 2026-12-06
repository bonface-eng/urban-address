import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type SourceInventory = {
  page_counts: Record<string, number>;
  records: Record<string, Array<{
    source_id: string;
    name: string;
    category: string;
    unit: string;
    barcode: string;
    sale_price_kes: string;
    cost_price_kes: string;
    stock_level: string;
    min_stock_alert: string;
    record_type: string;
    barcode_needs_review: boolean;
    missing_category: boolean;
  }>>;
};

const source = JSON.parse(
  readFileSync(join(process.cwd(), 'supabase/data/inventory_source_records_2026-12-06.json'), 'utf8')
) as SourceInventory;

describe('2026-12-06 inventory PDF extraction', () => {
  it('includes every row from all supplied PDF pages', () => {
    expect(source.page_counts).toEqual({ LOUNGE: 14, STORE: 8, CARWASH: 4 });
    expect(source.records.LOUNGE).toHaveLength(291);
    expect(source.records.STORE).toHaveLength(158);
    expect(source.records.CARWASH).toHaveLength(76);
  });

  it('preserves source IDs and routes each row to its correct business unit', () => {
    for (const [unit, rows] of Object.entries(source.records)) {
      expect(new Set(rows.map((row) => row.source_id)).size).toBe(rows.length);
      expect(rows.every((row) => row.unit === unit)).toBe(true);
      expect(rows.every((row) => row.record_type === (unit === 'CARWASH' ? 'SERVICE' : 'PRODUCT'))).toBe(true);
    }
  });

  it('keeps zero cost, negative stock, blank categories, and uncertain barcode text reviewable', () => {
    expect(source.records.LOUNGE.some((row) => row.cost_price_kes === '0')).toBe(true);
    expect(source.records.LOUNGE.some((row) => row.cost_price_kes !== '0')).toBe(true);
    expect(source.records.LOUNGE.some((row) => Number(row.stock_level) < 0)).toBe(true);
    expect(source.records.LOUNGE.some((row) => row.barcode_needs_review && /[eE][+-]?\d/.test(row.barcode))).toBe(true);
    expect(source.records.STORE.filter((row) => row.missing_category)).toHaveLength(65);
    expect(source.records.LOUNGE.filter((row) => row.missing_category)).toHaveLength(2);
  });

  it('keeps Car Wash records as unlimited, saleable services with source categories', () => {
    expect(source.records.CARWASH.every((row) => row.stock_level === 'UNLIMITED')).toBe(true);
    expect(source.records.CARWASH.every((row) => row.record_type === 'SERVICE')).toBe(true);
    expect(new Set(source.records.CARWASH.map((row) => row.category))).toEqual(
      new Set(['Carpets and Rugs', 'Detailing', 'Maintenance', 'Special', 'Wash'])
    );
  });
});
