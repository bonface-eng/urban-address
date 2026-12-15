-- Naka Lounge sales backfill (2026-12-15, Nairobi)
-- Source: printed "Bill Quotation" (13 sales, KES 32,800). Cashier: Jane Maina.
-- SAFE / IDEMPOTENT / TRANSACTIONAL.
--
-- RULES honored:
-- - NO writes in DRY RUN (default). APPLY requires v_apply=true and COMMIT.
-- - Skips any REF ID that already exists (no overwrite/delete).
-- - Does not invent data; unknown payment method left NULL. No payment records.
-- - Resolves products by name from inventory (unit=LOUNGE, department=LOUNGE). Fails on missing/ambiguous.
-- - Deducts stock only for newly inserted sales. Single transaction.
--
-- HOW TO RUN:
-- 1) BACKUP first (required): pg_dump "$SUPABASE_DB_URL" --data-only --table=public.orders --table=public.order_items --table=public.inventory -Fc -f backup-naka-lounge-20261215-before-backfill.dump
-- 2) Run this whole script in Supabase SQL Editor. DRY RUN defaults to TRUE (ROLLBACK at end).
-- 3) Review NOTICE output (existing refs, resolved products, would-insert rows, stock deltas).
-- 4) To APPLY: set v_apply := true in the DO block, re-run. Script COMMITs only when v_apply=true and no errors.

BEGIN;

DO $$
DECLARE
  v_apply boolean := false; -- SET TO true ONLY AFTER DRY RUN REVIEW + BACKUP
  v_branch_id text := 'default-naka';
  v_branch_name text := 'Default - Naka Branch';
  v_cashier_name text := 'Jane Maina';
  v_cashier_id text := NULL; -- unknown; do not invent
  v_sale record;
  v_item record;
  v_product record;
  v_existing_id text;
  v_items_json jsonb;
  v_total numeric(12,2);
  v_inserted int := 0;
  v_skipped int := 0;
  v_stock_changes text := '';
  v_line_total numeric(12,2);
  v_unit_price numeric(12,2);
  v_qty numeric(12,2);
  v_name text;
  v_candidates int;
  v_now_ms bigint := (EXTRACT(EPOCH FROM now()) * 1000)::bigint;
BEGIN
  -- Guard: ensure expected schema
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='department') THEN
    RAISE EXCEPTION 'orders.department missing; cannot safely backfill Lounge order';
  END IF;

  -- Temp input
  CREATE TEMP TABLE tmp_backfill_sales (
    ref_id text PRIMARY KEY,
    sale_time_nairobi text NOT NULL,
    sale_ts_ms bigint NOT NULL,
    table_no text NOT NULL,
    expected_total numeric(12,2) NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE tmp_backfill_items (
    ref_id text NOT NULL,
    line_no int NOT NULL,
    receipt_name text NOT NULL,
    qty numeric(12,2) NOT NULL,
    line_total numeric(12,2) NOT NULL,
    name_pattern text NOT NULL,      -- ilike pattern
    name_exact text NULL,             -- preferred exact lower(name) match
    forbid_pattern text NULL,         -- exclude pattern
    PRIMARY KEY (ref_id, line_no)
  ) ON COMMIT DROP;

  INSERT INTO tmp_backfill_sales VALUES
  ('8e5c191e-4797-4c1d-8d65-02058cf690af','2026-12-15 17:40:00+03',1797345600000,'01',2000),
  ('3ce76810-94de-43b4-9089-79ee207c7a2c','2026-12-15 17:39:00+03',1797345540000,'04',2100),
  ('eee57b42-c6c5-48d5-958a-1da505af1d08','2026-12-15 18:53:00+03',1797349980000,'02',1800),
  ('5cc2abdc-4732-409a-8096-53708e23f918','2026-12-15 19:10:00+03',1797351000000,'03',3100),
  ('04e7a997-d35c-4522-bf29-cdf61e8d1bff','2026-12-15 18:52:00+03',1797349920000,'04',1500),
  ('faa12084-7d30-49d4-8d49-0da3ef90cf25','2026-12-15 18:54:00+03',1797350040000,'09',1400),
  ('16c9347b-71d5-483f-bd6c-563a4afa8f56','2026-12-15 18:56:00+03',1797350160000,'14',3700),
  ('542a6a38-6ecc-4b97-ac2a-b0577ba9b0e6','2026-12-15 19:17:00+03',1797351420000,'13',6800),
  ('b5555302-8254-440c-9baf-fb7966300e32','2026-12-15 19:34:00+03',1797352440000,'06',2000),
  ('30871090-f11e-496f-8dca-c15f016a3944','2026-12-15 19:43:00+03',1797352980000,'15',300),
  ('6387ba02-c7c5-4bba-9f70-137257241159','2026-12-15 21:08:00+03',1797358080000,'07',3400),
  ('17ec4a38-5b6a-46eb-8c17-61d888459084','2026-12-15 20:56:00+03',1797357360000,'17',300),
  ('a8b8723a-c120-48e2-b849-5e664d9135ce','2026-12-15 21:22:00+03',1797358920000,'15',4400);

  -- Items: (ref, line, receipt_name, qty, line_total, ilike pattern, preferred exact lower(name), forbid pattern)
  INSERT INTO tmp_backfill_items VALUES
  -- 8e5c191e
  ('8e5c191e-4797-4c1d-8d65-02058cf690af',1,'guiness btl',3,900,'%guinness%','guinness','%can%'),
  ('8e5c191e-4797-4c1d-8d65-02058cf690af',2,'Tusker Cider',2,600,'%tusker cider%','tusker cider','%can%'),
  ('8e5c191e-4797-4c1d-8d65-02058cf690af',3,'SMIRNOFF Black Ice',1,300,'%smirnoff black ice%','smirnoff black ice b','%can%'),
  ('8e5c191e-4797-4c1d-8d65-02058cf690af',4,'Keringet 1 Litre',1,200,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  -- 3ce76810
  ('3ce76810-94de-43b4-9089-79ee207c7a2c',1,'White Cap Lager',2,600,'%white cap lager%','white cap lager','%can%'),
  ('3ce76810-94de-43b4-9089-79ee207c7a2c',2,'smirnoff ice raspbe',4,1200,'%smirnoff ice rasp%','smirnoff ice raspberry bottle','%can%'),
  ('3ce76810-94de-43b4-9089-79ee207c7a2c',3,'Monster Energy DRIN',1,300,'%monster energy%','monster energy drink 330ml',NULL),
  -- eee57b42
  ('eee57b42-c6c5-48d5-958a-1da505af1d08',1,'Tusker Lager',2,600,'%tusker lager%','tusker lager','%can%'),
  ('eee57b42-c6c5-48d5-958a-1da505af1d08',2,'smirnoff ice raspbe',2,600,'%smirnoff ice rasp%','smirnoff ice raspberry bottle','%can%'),
  ('eee57b42-c6c5-48d5-958a-1da505af1d08',3,'Tusker Lite BEER',2,600,'%tusker lite%','tusker lite beer','%can%'),
  -- 5cc2abdc
  ('5cc2abdc-4732-409a-8096-53708e23f918',1,'John Bar Black 750',1,2700,'%john bar black%750%','john bar black 750 ml',NULL),
  ('5cc2abdc-4732-409a-8096-53708e23f918',2,'Keringet 1 Litre',2,400,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  -- 04e7a997
  ('04e7a997-d35c-4522-bf29-cdf61e8d1bff',1,'Tusker Cider',1,300,'%tusker cider%','tusker cider','%can%'),
  ('04e7a997-d35c-4522-bf29-cdf61e8d1bff',2,'Guinness',1,300,'%guinness%','guinness','%can%'),
  ('04e7a997-d35c-4522-bf29-cdf61e8d1bff',3,'White Cap Lager',3,900,'%white cap lager%','white cap lager','%can%'),
  -- faa12084
  ('faa12084-7d30-49d4-8d49-0da3ef90cf25',1,'guiness btl',2,600,'%guinness%','guinness','%can%'),
  ('faa12084-7d30-49d4-8d49-0da3ef90cf25',2,'Tusker Lager',2,600,'%tusker lager%','tusker lager','%can%'),
  ('faa12084-7d30-49d4-8d49-0da3ef90cf25',3,'Keringet 1 Litre',1,200,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  -- 16c9347b
  ('16c9347b-71d5-483f-bd6c-563a4afa8f56',1,'Johnnie walker blon',1,3300,'%johnnie walker%blon%','johnnie walker blonde 750ml',NULL),
  ('16c9347b-71d5-483f-bd6c-563a4afa8f56',2,'Keringet 1 Litre',2,400,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  -- 542a6a38
  ('542a6a38-6ecc-4b97-ac2a-b0577ba9b0e6',1,'J.W Black 1 Litre',1,6500,'%j.w black%1 litre%','j.w black 1 litre',NULL),
  ('542a6a38-6ecc-4b97-ac2a-b0577ba9b0e6',2,'Keringet 1 Litre',1,200,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  ('542a6a38-6ecc-4b97-ac2a-b0577ba9b0e6',3,'Soda Bottle',1,100,'%soda bottle%','soda bottle',NULL),
  -- b5555302
  ('b5555302-8254-440c-9baf-fb7966300e32',1,'White Cap Lager',4,1200,'%white cap lager%','white cap lager','%can%'),
  ('b5555302-8254-440c-9baf-fb7966300e32',2,'Manyatta BTL',2,600,'%manyatta%btl%','manyatta btl','%can%'),
  ('b5555302-8254-440c-9baf-fb7966300e32',3,'White Coffee',1,200,'%white coffee%',NULL,NULL), -- MUST resolve in real DB or script fails
  -- 30871090
  ('30871090-f11e-496f-8dca-c15f016a3944',1,'Soda Bottle',3,300,'%soda bottle%','soda bottle',NULL),
  -- 6387ba02
  ('6387ba02-c7c5-4bba-9f70-137257241159',1,'Jinro 350ml',4,1600,'%jinro%350%','jinro 350ml',NULL),
  ('6387ba02-c7c5-4bba-9f70-137257241159',2,'Soda Bottle',3,300,'%soda bottle%','soda bottle',NULL),
  ('6387ba02-c7c5-4bba-9f70-137257241159',3,'Beef 1KG (Dry/Wet)',1,1200,'%beef 1kg%dry%wet%','beef 1kg (dry/wet)',NULL),
  ('6387ba02-c7c5-4bba-9f70-137257241159',4,'Ugali',3,300,'%ugali%','ugali','%staff%'),
  -- 17ec4a38
  ('17ec4a38-5b6a-46eb-8c17-61d888459084',1,'guiness btl',1,300,'%guinness%','guinness','%can%'),
  -- a8b8723a
  ('a8b8723a-c120-48e2-b849-5e664d9135ce',1,'Southern Comfort 75',1,3000,'%southern comfort%750%','southern comfort 750 ml',NULL),
  ('a8b8723a-c120-48e2-b849-5e664d9135ce',2,'Soda Bottle',1,100,'%soda bottle%','soda bottle',NULL),
  ('a8b8723a-c120-48e2-b849-5e664d9135ce',3,'Keringet 1 Litre',1,200,'%keringet%1%litre%','keringet 1 litre','%sparkling%'),
  ('a8b8723a-c120-48e2-b849-5e664d9135ce',4,'VAT 69 350 ml',1,1100,'%vat 69%350%','vat 69 350 ml',NULL);

  -- Sanity: expected grand total
  IF (SELECT sum(expected_total) FROM tmp_backfill_sales) <> 32800 THEN
    RAISE EXCEPTION 'Input total mismatch: expected 32800';
  END IF;
  IF (SELECT count(*) FROM tmp_backfill_sales) <> 13 THEN
    RAISE EXCEPTION 'Input count mismatch: expected 13';
  END IF;

  -- Report existing refs
  RAISE NOTICE '=== EXISTING REF CHECK ===';
  FOR v_sale IN
    SELECT s.ref_id, o.id as existing_id, o.status, o.total, o.timestamp_ms
    FROM tmp_backfill_sales s LEFT JOIN public.orders o ON o.id = s.ref_id
    ORDER BY s.sale_ts_ms
  LOOP
    IF v_sale.existing_id IS NOT NULL THEN
      RAISE NOTICE 'SKIP (already exists): % status=% total=%', v_sale.ref_id, v_sale.status, v_sale.total;
    ELSE
      RAISE NOTICE 'MISSING (will insert): %', v_sale.ref_id;
    END IF;
  END LOOP;

  -- Resolve products and validate
  RAISE NOTICE '=== PRODUCT RESOLUTION ===';
  CREATE TEMP TABLE tmp_resolved_items (
    ref_id text, line_no int, receipt_name text, qty numeric(12,2), line_total numeric(12,2),
    product_id text, product_name text, db_price numeric(12,2), db_stock numeric(12,2), category text
  ) ON COMMIT DROP;

  FOR v_item IN
    SELECT i.*, s.expected_total, s.sale_ts_ms, s.table_no
    FROM tmp_backfill_items i JOIN tmp_backfill_sales s ON s.ref_id=i.ref_id
    ORDER BY s.sale_ts_ms, i.line_no
  LOOP
    -- Prefer exact lower(name) match, then pattern match, within LOUNGE/LOUNGE non-archived
    SELECT * INTO v_product
    FROM public.inventory p
    WHERE p.unit='LOUNGE'
      AND (p.department='LOUNGE' OR p.department IS NULL)
      AND COALESCE(p.archived,false)=false
      AND (
        (v_item.name_exact IS NOT NULL AND lower(p.name)=lower(v_item.name_exact))
        OR (
          (v_item.name_exact IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.inventory p2
            WHERE p2.unit='LOUNGE' AND COALESCE(p2.archived,false)=false
              AND lower(p2.name)=lower(v_item.name_exact)
              AND (v_item.forbid_pattern IS NULL OR lower(p2.name) NOT LIKE lower(v_item.forbid_pattern))
          ))
          AND lower(p.name) LIKE lower(v_item.name_pattern)
        )
      )
      AND (v_item.forbid_pattern IS NULL OR lower(p.name) NOT LIKE lower(v_item.forbid_pattern))
    ORDER BY
      CASE WHEN v_item.name_exact IS NOT NULL AND lower(p.name)=lower(v_item.name_exact) THEN 0 ELSE 1 END,
      length(p.name)
    LIMIT 1;

    SELECT count(*) INTO v_candidates
    FROM public.inventory p
    WHERE p.unit='LOUNGE'
      AND (p.department='LOUNGE' OR p.department IS NULL)
      AND COALESCE(p.archived,false)=false
      AND (
        (v_item.name_exact IS NOT NULL AND lower(p.name)=lower(v_item.name_exact))
        OR lower(p.name) LIKE lower(v_item.name_pattern)
      )
      AND (v_item.forbid_pattern IS NULL OR lower(p.name) NOT LIKE lower(v_item.forbid_pattern));

    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'MISSING PRODUCT MAPPING for receipt "%" (ref %, line %). No LOUNGE inventory match for pattern "%" / exact "%". STOP.',
        v_item.receipt_name, v_item.ref_id, v_item.line_no, v_item.name_pattern, v_item.name_exact;
    END IF;

    -- Ambiguity guard: if no exact match and multiple pattern candidates, stop.
    IF (v_item.name_exact IS NULL OR lower(v_product.name) <> lower(v_item.name_exact)) AND v_candidates > 1 THEN
      RAISE EXCEPTION 'AMBIGUOUS PRODUCT MAPPING for receipt "%" (ref %, line %). % candidates match pattern "%". STOP.',
        v_item.receipt_name, v_item.ref_id, v_item.line_no, v_candidates, v_item.name_pattern;
    END IF;

    v_unit_price := round((v_item.line_total / NULLIF(v_item.qty,0))::numeric, 2);
    RAISE NOTICE 'MAP: "%" -> "%" (id=%, db_price=%, receipt_unit=%, qty=%, line_total=%, stock=%) %',
      v_item.receipt_name, v_product.name, v_product.id, v_product.price, v_unit_price, v_item.qty, v_item.line_total, v_product.stock_level,
      CASE WHEN v_product.price IS DISTINCT FROM v_unit_price THEN '[PRICE DIFFERS - receipt price will be used]' ELSE '[price ok]' END;

    INSERT INTO tmp_resolved_items VALUES (
      v_item.ref_id, v_item.line_no, v_item.receipt_name, v_item.qty, v_item.line_total,
      v_product.id, v_product.name, v_product.price, v_product.stock_level, v_product.category
    );
  END LOOP;

  -- Insert sales
  RAISE NOTICE '=== % MODE ===', CASE WHEN v_apply THEN 'APPLY' ELSE 'DRY RUN (no commit)' END;
  FOR v_sale IN SELECT * FROM tmp_backfill_sales ORDER BY sale_ts_ms LOOP
    SELECT id INTO v_existing_id FROM public.orders WHERE id = v_sale.ref_id;
    IF v_existing_id IS NOT NULL THEN
      v_skipped := v_skipped + 1;
      RAISE NOTICE 'SKIP existing ref %', v_sale.ref_id;
      CONTINUE;
    END IF;

    SELECT jsonb_agg(
      jsonb_build_object(
        'productId', r.product_id,
        'name', r.product_name,
        'price', round((r.line_total / NULLIF(r.qty,0))::numeric, 2),
        'quantity', r.qty,
        'category', COALESCE(r.category,'General'),
        'status', 'COMMITTED',
        'department', 'LOUNGE'
      ) ORDER BY r.line_no
    ), sum(r.line_total)
    INTO v_items_json, v_total
    FROM tmp_resolved_items r WHERE r.ref_id = v_sale.ref_id;

    IF v_total IS DISTINCT FROM v_sale.expected_total THEN
      RAISE EXCEPTION 'TOTAL MISMATCH ref %: computed % expected %', v_sale.ref_id, v_total, v_sale.expected_total;
    END IF;

    RAISE NOTICE 'INSERT ref=% table=% time=% total=% items=%', v_sale.ref_id, v_sale.table_no, v_sale.sale_time_nairobi, v_total, jsonb_array_length(v_items_json);

    IF v_apply THEN
      INSERT INTO public.orders (
        id, firebase_id, type, department, status, total, discount, tip, tax,
        payment_method, cashier_id, cashier_name, branch_id, branch_name,
        table_number, timestamp_ms, paid_at, inventory_synced, items, raw_data
      ) VALUES (
        v_sale.ref_id, v_sale.ref_id, 'LOUNGE', 'LOUNGE', 'PAID', v_total, 0, 0, 0,
        NULL, v_cashier_id, v_cashier_name, v_branch_id, v_branch_name,
        v_sale.table_no, v_sale.sale_ts_ms, v_sale.sale_ts_ms, true, v_items_json,
        jsonb_build_object('backfill', true, 'backfill_source', 'printed_bill_quotation_2026-12-15', 'backfill_ref', v_sale.ref_id, 'backfilled_at_ms', v_now_ms)
      )
      ON CONFLICT (id) DO NOTHING;

      IF FOUND THEN
        -- deduct stock only when row was actually inserted
        FOR v_item IN SELECT * FROM tmp_resolved_items WHERE ref_id = v_sale.ref_id ORDER BY line_no LOOP
          UPDATE public.inventory
          SET stock_level = COALESCE(stock_level,0) - v_item.qty,
              updated_at = now()
          WHERE id = v_item.product_id;
          RAISE NOTICE 'STOCK DEDUCT: % (% ) -% => new_level=%', v_item.product_name, v_item.product_id, v_item.qty,
            (SELECT stock_level FROM public.inventory WHERE id=v_item.product_id);
        END LOOP;
        v_inserted := v_inserted + 1;
      ELSE
        v_skipped := v_skipped + 1;
        RAISE NOTICE 'SKIP conflict on insert ref %', v_sale.ref_id;
      END IF;
    END IF;
  END LOOP;

  RAISE NOTICE '=== SUMMARY === inserted=% skipped=% expected_count=13 expected_total=32800 apply=%', v_inserted, v_skipped, v_apply;

  IF NOT v_apply THEN
    RAISE NOTICE 'DRY RUN COMPLETE - ROLLING BACK (no data written). Set v_apply=true to APPLY.';
  END IF;
END $$;

-- DRY RUN default: rollback. For APPLY, change the DO block v_apply to true AND replace ROLLBACK with COMMIT.
ROLLBACK;
