-- Reconcile two Lounge import source rows to existing canonical products.
-- This is intentionally non-destructive: it does not insert products, alter
-- prices/stock, rewrite sales, or merge inventory quantities.
-- The same canonical products already carry their own distinct source rows.
BEGIN;

DO $$
DECLARE
  v_richot integer;
  v_sausage integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.inventory
    WHERE id = '058dad1f-c8d3-4859-a8f1-68526d747c8b'
      AND unit = 'LOUNGE' AND lower(btrim(name)) = 'richot 750ml'
      AND archived = false AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Canonical Richot 750ml inventory row is missing; refusing reconciliation.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.inventory
    WHERE id = 'c734a94f-43ee-4ae4-9c59-4ed49c0b7a9b'
      AND unit = 'LOUNGE' AND lower(btrim(name)) = 'sausage'
      AND archived = false AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Canonical Sausage inventory row is missing; refusing reconciliation.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.inventory_import_reconciliation
    WHERE source_ref = 'INVENTORY-PDF:LOUNGE:VcXopxG0Bn5d2yv2IJMh'
      AND target_id NOT IN (
        '9be97831-43aa-4803-8190-9ab9968f4bab',
        '058dad1f-c8d3-4859-a8f1-68526d747c8b'
      )
  ) OR NOT EXISTS (
    SELECT 1 FROM public.inventory_import_reconciliation
    WHERE source_ref = 'INVENTORY-PDF:LOUNGE:VcXopxG0Bn5d2yv2IJMh'
      AND source_id = 'VcXopxG0Bn5d2yv2IJMh'
      AND source_name = 'richot 750ml'
      AND source_sale_price = 1800
      AND source_stock_level = '1'
  ) THEN
    RAISE EXCEPTION 'Unexpected Richot source reconciliation state; refusing update.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.inventory_import_reconciliation
    WHERE source_ref = 'INVENTORY-PDF:LOUNGE:19NX61nkkRbBdxcDR1tP'
      AND target_id NOT IN (
        'a4e8bde7-56f5-417c-b7ad-97dc4cc9a819',
        'c734a94f-43ee-4ae4-9c59-4ed49c0b7a9b'
      )
  ) OR NOT EXISTS (
    SELECT 1 FROM public.inventory_import_reconciliation
    WHERE source_ref = 'INVENTORY-PDF:LOUNGE:19NX61nkkRbBdxcDR1tP'
      AND source_id = '19NX61nkkRbBdxcDR1tP'
      AND source_name = 'SAUSAGE'
      AND source_sale_price = 50
      AND source_stock_level = '263'
  ) THEN
    RAISE EXCEPTION 'Unexpected Sausage source reconciliation state; refusing update.';
  END IF;

  UPDATE public.inventory_import_reconciliation
  SET target_id = '058dad1f-c8d3-4859-a8f1-68526d747c8b',
      outcome = 'updated',
      needs_review = true,
      review_notes = 'Mapped to existing active canonical Richot 750ml product to prevent a duplicate. Current price KES 2,000 and stock 2 preserved; source row records KES 1,800 and stock 1. Source discrepancy retained for review.'
  WHERE source_ref = 'INVENTORY-PDF:LOUNGE:VcXopxG0Bn5d2yv2IJMh'
    AND target_id = '9be97831-43aa-4803-8190-9ab9968f4bab';

  GET DIAGNOSTICS v_richot = ROW_COUNT;

  UPDATE public.inventory_import_reconciliation
  SET target_id = 'c734a94f-43ee-4ae4-9c59-4ed49c0b7a9b',
      outcome = 'updated',
      needs_review = true,
      review_notes = 'Mapped to existing active canonical Sausage product to prevent a duplicate. Current price KES 50 and stock 60 preserved because the current row has historical order references and stock movements; source row records stock 263. Source discrepancy retained for review.'
  WHERE source_ref = 'INVENTORY-PDF:LOUNGE:19NX61nkkRbBdxcDR1tP'
    AND target_id = 'a4e8bde7-56f5-417c-b7ad-97dc4cc9a819';

  GET DIAGNOSTICS v_sausage = ROW_COUNT;

  IF v_richot NOT IN (0, 1) OR v_sausage NOT IN (0, 1) THEN
    RAISE EXCEPTION 'Unexpected reconciliation row count (Richot %, Sausage %).', v_richot, v_sausage;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.inventory_import_reconciliation
    WHERE source_ref IN (
      'INVENTORY-PDF:LOUNGE:VcXopxG0Bn5d2yv2IJMh',
      'INVENTORY-PDF:LOUNGE:19NX61nkkRbBdxcDR1tP'
    )
      AND target_id NOT IN (
        '058dad1f-c8d3-4859-a8f1-68526d747c8b',
        'c734a94f-43ee-4ae4-9c59-4ed49c0b7a9b'
      )
  ) THEN
    RAISE EXCEPTION 'Reconciliation did not converge to the canonical targets.';
  END IF;
END $$;

COMMIT;
