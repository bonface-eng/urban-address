-- Import Store Inventory
-- Source audit ref: UAX-AUD-957188
-- Rows: 150
-- Idempotent & non-destructive: skips items already imported by INVENTORY-PDF:*, matches partial unique index (WHERE archived = false),
-- and never overwrites existing prices, stock levels, categories, or admin edits.

BEGIN;

INSERT INTO public.inventory (
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
SELECT
  v.id::text,
  v.name::text,
  v.original_name::text,
  v.category::text,
  v.subcategory::text,
  v.size::text,
  v.price::numeric(12,2),
  v.stock_level::numeric(12,2),
  v.unit::text,
  v.track_stock::boolean,
  v.is_active::boolean,
  v.archived::boolean,
  v.needs_review::boolean,
  v.review_notes::text,
  v.source_ref::text,
  v.created_at::timestamptz,
  v.updated_at::timestamptz
FROM (VALUES
(gen_random_uuid()::text, 'Gladiator Dashboard Polish 45', 'GLADIATOR DASHBOARD POLISH 45...', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 28, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''GLADIATOR DASHBOARD POLISH 45...'' to ''GLADIATOR DASHBOARD POLISH 45''', 'UAX-AUD-957188#SN1', now(), now()),
(gen_random_uuid()::text, 'Black & White 750ml', 'BLACK & WHITE 750ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '750 ML', NULL, 5, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed; Merged with S/N 14 (qty 2 + 3 = 5)', 'UAX-AUD-957188#SN2', now(), now()),
(gen_random_uuid()::text, 'Oto Degreaser', 'OTO DEGREASER', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 3, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN3', now(), now()),
(gen_random_uuid()::text, 'Sausage', 'SAUSAGE', 'FOOD', 'Store Merchandise', NULL, NULL, 22, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN4', now(), now()),
(gen_random_uuid()::text, 'Ac Pro Flamingo 500ml', 'AC PRO FLAMINGO 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN5', now(), now()),
(gen_random_uuid()::text, 'Aero Air Freshener', 'AERO AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 11, 'STORE', True, true, false, False, 'Fixed typos from ''AERO AIRFRESHENER'' to ''AERO AIR FRESHENER''', 'UAX-AUD-957188#SN6', now(), now()),
(gen_random_uuid()::text, 'Aero Bathroom Air Freshener', 'AERO BATHROOM AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 12, 'STORE', True, true, false, False, 'Fixed typos from ''AERO BATHROOM AIRFRESHENER'' to ''AERO BATHROOM AIR FRESHENER''', 'UAX-AUD-957188#SN7', now(), now()),
(gen_random_uuid()::text, 'Aero Oud', 'AERO OUD', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN8', now(), now()),
(gen_random_uuid()::text, 'Afia 500ml', 'AFIA 500ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '500 ML', NULL, 62, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN9', now(), now()),
(gen_random_uuid()::text, 'Air Freshener Dr. Marcus', 'AIR FRESHNER DR MARCUS', 'ACCESSORIES', 'Accessories', NULL, NULL, 2, 'STORE', True, true, false, False, 'Fixed typos from ''AIR FRESHNER DR MARCUS'' to ''AIR FRESHENER DR MARCUS''', 'UAX-AUD-957188#SN10', now(), now()),
(gen_random_uuid()::text, 'Airfreshner', 'AIRFRESHNER', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN11', now(), now()),
(gen_random_uuid()::text, 'Anti Rust Spray Veslee 220ML', 'ANTI RUST SPRAY VESLEE 220ML', 'CLEANING', 'Store Merchandise', '220 ML', NULL, 8, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN12', now(), now()),
(gen_random_uuid()::text, 'Back Rest', 'BACK REST', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 3, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN13', now(), now()),
(gen_random_uuid()::text, 'Boot Organizer', 'BOOT ORGANIZER', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN15', now(), now()),
(gen_random_uuid()::text, 'Bosch Wiper', 'BOSCH WIPER', 'PARTS', 'Parts', NULL, NULL, 8, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN16', now(), now()),
(gen_random_uuid()::text, 'Buffing Sponge Standard', 'BUFFING SPONGE STANDARD', 'CLEANING', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN17', now(), now()),
(gen_random_uuid()::text, 'Car Cover', 'CAR COVER', 'ACCESSORIES', 'Accessories', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN18', now(), now()),
(gen_random_uuid()::text, 'Car Door Edge Protector 5m', 'CAR DOOR EDGE PROTECTOR 5M', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN19', now(), now()),
(gen_random_uuid()::text, 'Car Fm Player Cz 08', 'CAR FM PLAYER CZ 08', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN20', now(), now()),
(gen_random_uuid()::text, 'Car Fm Player Cz 09', 'CAR FM PLAYER CZ 09', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN21', now(), now()),
(gen_random_uuid()::text, 'Car Fm Player Cz 10', 'CAR FM PLAYER CZ 10', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN22', now(), now()),
(gen_random_uuid()::text, 'Car Fm Player Cz 14', 'CAR FM PLAYER CZ 14', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN23', now(), now()),
(gen_random_uuid()::text, 'Car Plan Trim And Bumper Shine', 'CAR PLAN TRIM AND BUMPER SHINE...', 'CLEANING', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''CAR PLAN TRIM AND BUMPER SHINE...'' to ''CAR PLAN TRIM AND BUMPER SHINE''', 'UAX-AUD-957188#SN24', now(), now()),
(gen_random_uuid()::text, 'Ceramic Coating Original', 'CERAMIC COATING ORIGINAL', 'CLEANING', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN25', now(), now()),
(gen_random_uuid()::text, 'Chamois Absorber 430MM By 320MM', 'CHAMOIS ABSOBER 430MM BY 320MM', 'ACCESSORIES', 'Store Merchandise', '430 MM', NULL, 5, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Fixed typos from ''CHAMOIS ABSOBER 430MM BY 320MM'' to ''CHAMOIS ABSORBER 430MM BY 320MM''', 'UAX-AUD-957188#SN26', now(), now()),
(gen_random_uuid()::text, 'Chamois Absorber Small', 'CHAMOIS ABSORBER SMALL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES', 'UAX-AUD-957188#SN27', now(), now()),
(gen_random_uuid()::text, 'Colour Magic Silver Black', 'COLOUR MAGIC SILVER BLACK', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN28', now(), now()),
(gen_random_uuid()::text, 'Cosmopolitan', 'COSMOPOLITAN', 'DRINKS', 'Cocktails / Drinks-in-Store', NULL, NULL, 14, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed; Merged with S/N 30 (qty 10 + 4 = 14)', 'UAX-AUD-957188#SN29', now(), now()),
(gen_random_uuid()::text, 'Crystal Coating Sword Pro 250ml', 'CRYSTAL COATING SWORD PRO 250ML', 'ACCESSORIES', 'Store Merchandise', '250 ML', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN31', now(), now()),
(gen_random_uuid()::text, 'Dashboard Polish Gladiator 295ML', 'DAHBOARD POLISH GLADIATOR 295ML', 'ACCESSORIES', 'Car Care & Cleaning', '295 ML', NULL, 1, 'STORE', True, true, false, False, 'Fixed typos from ''DAHBOARD POLISH GLADIATOR 295ML'' to ''DASHBOARD POLISH GLADIATOR 295ML''', 'UAX-AUD-957188#SN32', now(), now()),
(gen_random_uuid()::text, 'Dasani 500 ml', 'DASANI 500 ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '500 ML', NULL, 4, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN33', now(), now()),
(gen_random_uuid()::text, 'Dasani I Litre', 'DASANI I LITRE', 'DRINKS', 'Cocktails / Drinks-in-Store', NULL, NULL, 19, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN34', now(), now()),
(gen_random_uuid()::text, 'Dashboard Cover Fur', 'DASHBOARD COVER FUR', 'ACCESSORIES', 'Accessories', NULL, NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN35', now(), now()),
(gen_random_uuid()::text, 'Dashboard Polish Power Eagle 5', 'DASHBOARD POILSH POWER EAGLE 5...', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''DASHBOARD POILSH POWER EAGLE 5...'' to ''DASHBOARD POLISH POWER EAGLE 5''', 'UAX-AUD-957188#SN36', now(), now()),
(gen_random_uuid()::text, 'Dashboard Polish Flamingo 295ML', 'DASHBOARD POLISH FLAMINGO 295ML', 'ACCESSORIES', 'Car Care & Cleaning', '295 ML', NULL, 0, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN37', now(), now()),
(gen_random_uuid()::text, 'Dashboard Polish Flamingo Spra', 'DASHBOARD POLISH FLAMINGO SPRA...', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''DASHBOARD POLISH FLAMINGO SPRA...'' to ''DASHBOARD POLISH FLAMINGO SPRA''', 'UAX-AUD-957188#SN38', now(), now()),
(gen_random_uuid()::text, 'Dashboard Polish Max Romeo 500ml', 'DASHBOARD POLISH MAX ROMEO 500ML', 'ACCESSORIES', 'Car Care & Cleaning', '500 ML', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN39', now(), now()),
(gen_random_uuid()::text, 'Data Cable Sjx 47cc', 'DATA CABLE SJX 47CC', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN40', now(), now()),
(gen_random_uuid()::text, 'Data Cable Sjx 48', 'DATA CABLE SJX 48', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 3, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN41', now(), now()),
(gen_random_uuid()::text, 'Data Cable Sjx 53cc', 'DATA CABLE SJX 53CC', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN42', now(), now()),
(gen_random_uuid()::text, 'Data Cable Sjx 56cc', 'DATA CABLE SJX 56CC', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 3, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN43', now(), now()),
(gen_random_uuid()::text, 'Degreaser Hd Oto 500ml', 'DEGREASER HD OTO 500ML', 'CLEANING', 'Car Care & Cleaning', '500 ML', NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN44', now(), now()),
(gen_random_uuid()::text, 'Door Guard', 'DOOR GURD', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Fixed typos from ''DOOR GURD'' to ''DOOR GUARD''', 'UAX-AUD-957188#SN45', now(), now()),
(gen_random_uuid()::text, 'Dr. Marcus Air Freshener', 'DR MARCUS AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 6, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES; Fixed typos from ''DR MARCUS AIRFRESHENER'' to ''DR MARCUS AIR FRESHENER''', 'UAX-AUD-957188#SN46', now(), now()),
(gen_random_uuid()::text, 'Dr. Marcus Cockpit 750ml', 'DR MARCUS COCKPIT 750ML', 'ACCESSORIES', 'Store Merchandise', '750 ML', NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN47', now(), now()),
(gen_random_uuid()::text, 'Dr. Marcus Degreaser', 'DR MARCUS DECREASER', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Fixed typos from ''DR MARCUS DECREASER'' to ''DR MARCUS DEGREASER''', 'UAX-AUD-957188#SN48', now(), now()),
(gen_random_uuid()::text, 'Dr. Marcus Shining Spray Wax', 'DR MARCUS SHINING SPRAY WAX', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN49', now(), now()),
(gen_random_uuid()::text, 'Dr. Marcus Ultimate Shampoo', 'DR MARCUS ULTIMATE SHAMPOO', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN50', now(), now()),
(gen_random_uuid()::text, 'Earphone Ej 05', 'EARPHONE EJ 05', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN51', now(), now()),
(gen_random_uuid()::text, 'Earphone Ej 06', 'EARPHONE EJ 06', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN52', now(), now())
) AS v(
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
WHERE NOT EXISTS (
  SELECT 1 FROM public.inventory e
  WHERE e.unit = v.unit::text
    AND lower(e.name) = lower(v.name::text)
    AND e.archived = false
    AND e.source_ref LIKE 'INVENTORY-PDF:%'
)
ON CONFLICT (unit, lower(name), coalesce(size, '')) WHERE archived = false DO UPDATE SET
  original_name = COALESCE(NULLIF(public.inventory.original_name, ''), EXCLUDED.original_name),
  category = COALESCE(NULLIF(public.inventory.category, ''), EXCLUDED.category),
  subcategory = COALESCE(NULLIF(public.inventory.subcategory, ''), EXCLUDED.subcategory),
  stock_level = COALESCE(public.inventory.stock_level, EXCLUDED.stock_level),
  review_notes = COALESCE(NULLIF(public.inventory.review_notes, ''), NULLIF(EXCLUDED.review_notes, '')),
  source_ref = COALESCE(NULLIF(public.inventory.source_ref, ''), EXCLUDED.source_ref),
  updated_at = now()
WHERE public.inventory.original_name IS NULL
   OR public.inventory.original_name = ''
   OR public.inventory.category IS NULL
   OR public.inventory.category = ''
   OR public.inventory.subcategory IS NULL
   OR public.inventory.subcategory = ''
   OR public.inventory.stock_level IS NULL
   OR public.inventory.source_ref IS NULL
   OR public.inventory.source_ref = '';

INSERT INTO public.inventory (
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
SELECT
  v.id::text,
  v.name::text,
  v.original_name::text,
  v.category::text,
  v.subcategory::text,
  v.size::text,
  v.price::numeric(12,2),
  v.stock_level::numeric(12,2),
  v.unit::text,
  v.track_stock::boolean,
  v.is_active::boolean,
  v.archived::boolean,
  v.needs_review::boolean,
  v.review_notes::text,
  v.source_ref::text,
  v.created_at::timestamptz,
  v.updated_at::timestamptz
FROM (VALUES
(gen_random_uuid()::text, 'Earphone Ej 07', 'EARPHONE EJ 07', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN53', now(), now()),
(gen_random_uuid()::text, 'Eco Fp Pro Fix Point', 'ECO FP PRO FIX POINT', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN54', now(), now()),
(gen_random_uuid()::text, 'Engine Cleaner Shield 500ml', 'ENGINE CLEANER SHIELD 500ML', 'ACCESSORIES', 'Car Care & Cleaning', '500 ML', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN55', now(), now()),
(gen_random_uuid()::text, 'Farecla G3', 'FARECLA G3', 'CLEANING', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN56', now(), now()),
(gen_random_uuid()::text, 'Farecla G3 Wax', 'FARECLA G3 WAX', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN57', now(), now()),
(gen_random_uuid()::text, 'Fast Charger Ycd 03', 'FAST CHARGER YCD 03', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN58', now(), now()),
(gen_random_uuid()::text, 'Fast Charger Ycd 10t', 'FAST CHARGER YCD 10T', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN59', now(), now()),
(gen_random_uuid()::text, 'Fire Stop', 'FIRE STOP', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN60', now(), now()),
(gen_random_uuid()::text, 'Fire Stop Abri 500ml', 'FIRE STOP ABRI 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN61', now(), now()),
(gen_random_uuid()::text, 'First Aid Kit', 'FIRST AID KIT', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN62', now(), now()),
(gen_random_uuid()::text, 'Fix Point Wipers', 'FIX POINT WIPERS', 'ACCESSORIES', 'Accessories', NULL, NULL, 5, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN63', now(), now()),
(gen_random_uuid()::text, 'Fixpoint Wipers', 'FIXPOINT WIPPERS', 'ACCESSORIES', 'Accessories', NULL, NULL, 3, 'STORE', True, true, false, False, 'Fixed typos from ''FIXPOINT WIPPERS'' to ''FIXPOINT WIPERS''', 'UAX-AUD-957188#SN64', now(), now()),
(gen_random_uuid()::text, 'Flag Air Freshener', 'FLAG AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES; Fixed typos from ''FLAG AIRFRESHENER'' to ''FLAG AIR FRESHENER''', 'UAX-AUD-957188#SN65', now(), now()),
(gen_random_uuid()::text, 'Flamingo Car Wash Shampoo', 'FLAMINGO CAR WASH SHAMPOO', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN66', now(), now()),
(gen_random_uuid()::text, 'Flamingo Ceramic Coating Wax', 'FLAMINGO CERAMIC COATING WAX', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN67', now(), now()),
(gen_random_uuid()::text, 'Flamingo Colour Miracle', 'FLAMINGO COLOUR MIRACLE', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN68', now(), now()),
(gen_random_uuid()::text, 'Flamingo Coolant 1L', 'FLAMINGO COOLANT 1L', 'ACCESSORIES', 'Store Merchandise', '1 L', NULL, 8, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN69', now(), now()),
(gen_random_uuid()::text, 'Flamingo Dashboard Polish', 'FLAMINGO DASHBOARD POLISH', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 29, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN70', now(), now()),
(gen_random_uuid()::text, 'Flamingo Headlight Restorer', 'FLAMINGO HEADLIGHT RESTORER', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN71', now(), now()),
(gen_random_uuid()::text, 'Flamingo Leather Polish 500ml', 'FLAMINGO LEATHER POLISH 500ML', 'CLEANING', 'Car Care & Cleaning', '500 ML', NULL, 19, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN72', now(), now()),
(gen_random_uuid()::text, 'Flamingo Micro Fiber Towel', 'FLAMINGO MICRO FIBER TOWEL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 21, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN73', now(), now()),
(gen_random_uuid()::text, 'Flamingo Plastic Restorer 300ML', 'FLAMINGO PLASTIC RESTORER 300ML', 'CLEANING', 'Car Care & Cleaning', '300 ML', NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN74', now(), now()),
(gen_random_uuid()::text, 'Flamingo Polish Car Wax', 'FLAMINGO POLISH CAR WAX', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 8, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN75', now(), now()),
(gen_random_uuid()::text, 'Flamingo Protect And Shine 1.2l', 'FLAMINGO PROTECT AND SHINE 1.2L', 'ACCESSORIES', 'Store Merchandise', '1.2 L', NULL, 5, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN76', now(), now()),
(gen_random_uuid()::text, 'Flamingo Tire Form', 'FLAMINGO TIRE FORM', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN77', now(), now()),
(gen_random_uuid()::text, 'Flamingo Tire Gel 500ml', 'FLAMINGO TIRE GEL 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 18, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN78', now(), now()),
(gen_random_uuid()::text, 'Flamingo Tire Shine 500ml', 'FLAMINGO TIRE SHINE 500ML', 'TYRES', 'Tyres', '500 ML', NULL, 12, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN79', now(), now()),
(gen_random_uuid()::text, 'Flamingo Tire Shine 5L', 'FLAMINGO TIRE SHINE 5L', 'ACCESSORIES', 'Store Merchandise', '5 L', NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN80', now(), now()),
(gen_random_uuid()::text, 'Flamingo Wash And Wax 2L', 'FLAMINGO WASH AND WAX 2L', 'CLEANING', 'Car Care & Cleaning', '2 L', NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN81', now(), now()),
(gen_random_uuid()::text, 'Flamingo Wash And Wax 5L', 'FLAMINGO WASH AND WAX 5L', 'CLEANING', 'Car Care & Cleaning', '5 L', NULL, 1, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN82', now(), now()),
(gen_random_uuid()::text, 'Flamingo Wheel Cleaner', 'FLAMINGO WHEEL CLEANER', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN83', now(), now()),
(gen_random_uuid()::text, 'Floor Mat', 'FLOOR MAT', 'ACCESSORIES', 'Accessories', NULL, NULL, 14, 'STORE', True, true, false, False, '; Merged with S/N 85 (qty 2 + 12 = 14)', 'UAX-AUD-957188#SN84', now(), now()),
(gen_random_uuid()::text, 'Formula 1 Colour Magic 500ml', 'FORMULA 1 COLOUR MAGIC 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN86', now(), now()),
(gen_random_uuid()::text, 'Formula 1 Fast Wax 473ML', 'FORMULA 1 FAST WAX 473ML', 'CLEANING', 'Car Care & Cleaning', '473 ML', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN87', now(), now()),
(gen_random_uuid()::text, 'Formula 1 Mr Leather 237ML', 'FORMULA 1 MR LEATHER 237ML', 'ACCESSORIES', 'Store Merchandise', '237 ML', NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN88', now(), now()),
(gen_random_uuid()::text, 'Formula 1 Polishing', 'FORMULA 1 POLISHING', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN89', now(), now()),
(gen_random_uuid()::text, 'Getsun Tire Gel', 'GETSUN TIRE GEL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN90', now(), now()),
(gen_random_uuid()::text, 'Gladiator Shine And Protect', 'GLADIATOR  SHINE AND PROTECT', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 23, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN91', now(), now()),
(gen_random_uuid()::text, 'Handboss Universal Foam Cleaner', 'HANDBOSS UNIVERSAL FOAM CLEANER', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 24, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN92', now(), now()),
(gen_random_uuid()::text, 'Hard Shell Finish Liquid Wax T', 'HARD SHELL FINISH LIQUID WAX T...', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''HARD SHELL FINISH LIQUID WAX T...'' to ''HARD SHELL FINISH LIQUID WAX T''', 'UAX-AUD-957188#SN93', now(), now()),
(gen_random_uuid()::text, 'Headlight Restorer Gladiator 3', 'HEADLIGHT RESTORER GLADIATOR 3...', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''HEADLIGHT RESTORER GLADIATOR 3...'' to ''HEADLIGHT RESTORER GLADIATOR 3''', 'UAX-AUD-957188#SN94', now(), now()),
(gen_random_uuid()::text, 'Headlight Restorer Turtle Wax', 'HEADLIGHT RESTORER TURTLE WAX ...', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''HEADLIGHT RESTORER TURTLE WAX ...'' to ''HEADLIGHT RESTORER TURTLE WAX''', 'UAX-AUD-957188#SN95', now(), now()),
(gen_random_uuid()::text, 'Ikeda Air Freshener', 'IKEDA AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES; Fixed typos from ''IKEDA AIRFRESHENER'' to ''IKEDA AIR FRESHENER''', 'UAX-AUD-957188#SN96', now(), now()),
(gen_random_uuid()::text, 'Insurance Pocket', 'INSURENCE POCKET', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 12, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Fixed typos from ''INSURENCE POCKET'' to ''INSURANCE POCKET''', 'UAX-AUD-957188#SN97', now(), now()),
(gen_random_uuid()::text, 'Jet Black Turtle Wax 355ML', 'JET BLACK TURTLE WAX 355ML', 'ACCESSORIES', 'Car Care & Cleaning', '355 ML', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN98', now(), now()),
(gen_random_uuid()::text, 'Key Chain Box', 'KEY CHAIN BOX', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 5, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN99', now(), now()),
(gen_random_uuid()::text, 'Keychain', 'KEYCHAIN', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 15, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN100', now(), now()),
(gen_random_uuid()::text, 'License Plate Frame', 'LICENSE PLATE FRAME', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 13, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN101', now(), now()),
(gen_random_uuid()::text, 'Lock Nut Washer', 'LOCK NUT WASHER', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 3, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN102', now(), now()),
(gen_random_uuid()::text, 'Lock Nuts Normal', 'LOCK NUTS NORMAL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 15, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN103', now(), now())
) AS v(
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
WHERE NOT EXISTS (
  SELECT 1 FROM public.inventory e
  WHERE e.unit = v.unit::text
    AND lower(e.name) = lower(v.name::text)
    AND e.archived = false
    AND e.source_ref LIKE 'INVENTORY-PDF:%'
)
ON CONFLICT (unit, lower(name), coalesce(size, '')) WHERE archived = false DO UPDATE SET
  original_name = COALESCE(NULLIF(public.inventory.original_name, ''), EXCLUDED.original_name),
  category = COALESCE(NULLIF(public.inventory.category, ''), EXCLUDED.category),
  subcategory = COALESCE(NULLIF(public.inventory.subcategory, ''), EXCLUDED.subcategory),
  stock_level = COALESCE(public.inventory.stock_level, EXCLUDED.stock_level),
  review_notes = COALESCE(NULLIF(public.inventory.review_notes, ''), NULLIF(EXCLUDED.review_notes, '')),
  source_ref = COALESCE(NULLIF(public.inventory.source_ref, ''), EXCLUDED.source_ref),
  updated_at = now()
WHERE public.inventory.original_name IS NULL
   OR public.inventory.original_name = ''
   OR public.inventory.category IS NULL
   OR public.inventory.category = ''
   OR public.inventory.subcategory IS NULL
   OR public.inventory.subcategory = ''
   OR public.inventory.stock_level IS NULL
   OR public.inventory.source_ref IS NULL
   OR public.inventory.source_ref = '';

INSERT INTO public.inventory (
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
SELECT
  v.id::text,
  v.name::text,
  v.original_name::text,
  v.category::text,
  v.subcategory::text,
  v.size::text,
  v.price::numeric(12,2),
  v.stock_level::numeric(12,2),
  v.unit::text,
  v.track_stock::boolean,
  v.is_active::boolean,
  v.archived::boolean,
  v.needs_review::boolean,
  v.review_notes::text,
  v.source_ref::text,
  v.created_at::timestamptz,
  v.updated_at::timestamptz
FROM (VALUES
(gen_random_uuid()::text, 'Long Island', 'LONG ISLAND', 'DRINKS', 'Cocktails / Drinks-in-Store', NULL, NULL, 15, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN104', now(), now()),
(gen_random_uuid()::text, 'Maxromeo', 'MAXROMEO', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN105', now(), now()),
(gen_random_uuid()::text, 'Mazda Key Holder', 'MAZDA KEY HOLDER', 'ACCESSORIES', 'Accessories', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES', 'UAX-AUD-957188#SN106', now(), now()),
(gen_random_uuid()::text, 'Minute Maid 400ML', 'MINUTE MAID 400ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '400 ML', NULL, 10, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN107', now(), now()),
(gen_random_uuid()::text, 'Mix Go', 'MIX GO', 'DRINKS', 'Cocktails / Drinks-in-Store', NULL, NULL, 90, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN108', now(), now()),
(gen_random_uuid()::text, 'Moje Auto Big', 'MOJE AUTO BIG', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN109', now(), now()),
(gen_random_uuid()::text, 'Moje Auto Small', 'MOJE AUTO SMALL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN110', now(), now()),
(gen_random_uuid()::text, 'Neckband Headphone', 'NECKBAND HEADPHONE', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN111', now(), now()),
(gen_random_uuid()::text, 'Oto Degreaser 500ml', 'OTO DECREASER 500ML', 'CLEANING', 'Car Care & Cleaning', '500 ML', NULL, 4, 'STORE', True, true, false, False, 'Fixed typos from ''OTO DECREASER 500ML'' to ''OTO DEGREASER 500ML''', 'UAX-AUD-957188#SN112', now(), now()),
(gen_random_uuid()::text, 'Oto Degreaser 5L', 'OTO DECREASER 5L', 'ACCESSORIES', 'Car Care & Cleaning', '5 L', NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Fixed typos from ''OTO DECREASER 5L'' to ''OTO DEGREASER 5L''', 'UAX-AUD-957188#SN113', now(), now()),
(gen_random_uuid()::text, 'Power Eagle Dashboard Shine 50', 'POWER EAGLE DASHBOARD SHINE 50...', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 23, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES; Name truncated in source PDF (...); Fixed typos from ''POWER EAGLE DASHBOARD SHINE 50...'' to ''POWER EAGLE DASHBOARD SHINE 50''', 'UAX-AUD-957188#SN114', now(), now()),
(gen_random_uuid()::text, 'Power Eagle Electronic Cleaner', 'POWER EAGLE ELECTRONIC CLEANER...', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING; Name truncated in source PDF (...); Fixed typos from ''POWER EAGLE ELECTRONIC CLEANER...'' to ''POWER EAGLE ELECTRONIC CLEANER''', 'UAX-AUD-957188#SN115', now(), now()),
(gen_random_uuid()::text, 'Power Eagle Tireshine 500ml', 'POWER EAGLE TIRESHINE 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN116', now(), now()),
(gen_random_uuid()::text, 'Powerbank 22.5w', 'POWERBANK 22.5W', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN117', now(), now()),
(gen_random_uuid()::text, 'Powerbank Superfast', 'POWERBANK SUPERFAST', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN118', now(), now()),
(gen_random_uuid()::text, 'Protetact Flamingo 1.2l', 'PROTETACT FLAMINGO 1.2L', 'ACCESSORIES', 'Store Merchandise', '1.2 L', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN119', now(), now()),
(gen_random_uuid()::text, 'Road Star', 'ROAD STAR', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN120', now(), now()),
(gen_random_uuid()::text, 'Rubbing Compound Flamingo', 'RUBBING COMPOUND FLAMINGO', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN121', now(), now()),
(gen_random_uuid()::text, 'Rubbing Compound Veslee 230G', 'RUBBING COMPOUND VESLEE 230G', 'ACCESSORIES', 'Store Merchandise', '230 G', NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN122', now(), now()),
(gen_random_uuid()::text, 'Soda Bottle 300ML', 'S0DA BOTTLE 300ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '300 ML', NULL, 41, 'STORE', True, true, false, False, 'Fixed typos from ''S0DA BOTTLE 300ML'' to ''SODA BOTTLE 300ML''', 'UAX-AUD-957188#SN123', now(), now()),
(gen_random_uuid()::text, 'Sameili Air Freshener', 'SAMEILI AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 3, 'STORE', True, true, false, True, 'Inferred category ACCESSORIES; Fixed typos from ''SAMEILI AIRFRESHENER'' to ''SAMEILI AIR FRESHENER''', 'UAX-AUD-957188#SN124', now(), now()),
(gen_random_uuid()::text, 'Scratch Remover Gladiator', 'SCRATCH REMOVER GLADIATOR', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN125', now(), now()),
(gen_random_uuid()::text, 'Selfie Stick', 'SELFIE STICK', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN126', now(), now()),
(gen_random_uuid()::text, 'Shield Sheen 300ML', 'SHIELD SHEEN 300ML', 'CLEANING', 'Store Merchandise', '300 ML', NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN127', now(), now()),
(gen_random_uuid()::text, 'Shoulder Pad Omp', 'SHOULDER PAD OMP', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN128', now(), now()),
(gen_random_uuid()::text, 'Soda Plastic 350ml', 'SODA  PLASTIC 350ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '350 ML', NULL, 14, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN129', now(), now()),
(gen_random_uuid()::text, 'Soda Plastic 500ml', 'SODA PLASTIC 500ML', 'DRINKS', 'Cocktails / Drinks-in-Store', '500 ML', NULL, 27, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN130', now(), now()),
(gen_random_uuid()::text, 'Sponge', 'SPONGE', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 11, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN131', now(), now()),
(gen_random_uuid()::text, 'Sponge Oils', 'SPONGE OILS', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 4, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN132', now(), now()),
(gen_random_uuid()::text, 'Spray Paint', 'SPRAY PAINT', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 10, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN133', now(), now()),
(gen_random_uuid()::text, 'Spray Paint Hi Stick 450ML', 'SPRAY PAINT HI STICK 450ML', 'ACCESSORIES', 'Store Merchandise', '450 ML', NULL, 4, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN134', now(), now()),
(gen_random_uuid()::text, 'Steering Cover', 'STEERING COVER', 'ACCESSORIES', 'Accessories', NULL, NULL, 1, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN135', now(), now()),
(gen_random_uuid()::text, 'Tailight', 'TAILIGHT', 'ACCESSORIES', 'Accessories', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN136', now(), now()),
(gen_random_uuid()::text, 'Tissue Holder', 'TISSUE HOLDER', 'ACCESSORIES', 'Accessories', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN138', now(), now()),
(gen_random_uuid()::text, 'True Wireless Earphones', 'TRUE WIRELESS EARPHONES', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN139', now(), now()),
(gen_random_uuid()::text, 'Turtlewax Dashboard Spray', 'TURTLEWAX DASHBOAD SPRAY', 'ACCESSORIES', 'Car Care & Cleaning', NULL, NULL, 8, 'STORE', True, true, false, False, 'Fixed typos from ''TURTLEWAX DASHBOAD SPRAY'' to ''TURTLEWAX DASHBOARD SPRAY''', 'UAX-AUD-957188#SN140', now(), now()),
(gen_random_uuid()::text, 'Turtlewax Jet Black 500ml', 'TURTLEWAX JET BLACK 500ML', 'CLEANING', 'Car Care & Cleaning', '500 ML', NULL, 1, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN141', now(), now()),
(gen_random_uuid()::text, 'Turtlewax Polish', 'TURTLEWAX POLISH', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN142', now(), now()),
(gen_random_uuid()::text, 'Type C Data Cable', 'TYPE C DATA CABLE', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN143', now(), now()),
(gen_random_uuid()::text, 'Urban 26', 'URBAN 26', 'DRINKS', 'Cocktails / Drinks-in-Store', NULL, NULL, 4, 'STORE', True, true, false, True, 'Drinks/food kept in STORE unit as printed', 'UAX-AUD-957188#SN144', now(), now()),
(gen_random_uuid()::text, 'USB To Type C Data Cable', 'USB TO TYPE C DATA CABLE', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN145', now(), now()),
(gen_random_uuid()::text, 'Veslee Electronic Cleaner 450ML', 'VESLEE ELECTRONIC CLEANER 450ML', 'CLEANING', 'Car Care & Cleaning', '450 ML', NULL, 2, 'STORE', True, true, false, True, 'Inferred category CLEANING', 'UAX-AUD-957188#SN146', now(), now()),
(gen_random_uuid()::text, 'Veslee Tire Gel', 'VESLEE TIRE GEL', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN147', now(), now()),
(gen_random_uuid()::text, 'Water Mark Remover 500ml', 'WATER MARK REMOVER 500ML', 'ACCESSORIES', 'Store Merchandise', '500 ML', NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN148', now(), now()),
(gen_random_uuid()::text, 'Watermark Remover', 'WATERMARK REMOVER', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 6, 'STORE', True, true, false, True, 'Defaulted missing category to ACCESSORIES', 'UAX-AUD-957188#SN149', now(), now()),
(gen_random_uuid()::text, 'Wheel And Tire Spray Cleaner P', 'WHEEL AND TIRE SPRAY CLEANER P...', 'CLEANING', 'Car Care & Cleaning', NULL, NULL, 1, 'STORE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''WHEEL AND TIRE SPRAY CLEANER P...'' to ''WHEEL AND TIRE SPRAY CLEANER P''', 'UAX-AUD-957188#SN150', now(), now()),
(gen_random_uuid()::text, 'Windshield Washer Flamingo 500ml', 'WINDSHIELD WASHER FLAMINGO 500ML', 'ACCESSORIES', 'Car Care & Cleaning', '500 ML', NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN151', now(), now()),
(gen_random_uuid()::text, 'Winso Air Freshener', 'WINSO AIRFRESHENER', 'ACCESSORIES', 'Accessories', NULL, NULL, 18, 'STORE', True, true, false, False, 'Fixed typos from ''WINSO AIRFRESHENER'' to ''WINSO AIR FRESHENER''', 'UAX-AUD-957188#SN152', now(), now()),
(gen_random_uuid()::text, 'Wireless Headset Ts 5', 'WIRELESS HEADSET TS 5', 'ACCESSORIES', 'Store Merchandise', NULL, NULL, 2, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN153', now(), now()),
(gen_random_uuid()::text, 'Wireless Keyboard And Mouse Set', 'WIRELESS KEYBOARD AND MOUSE SET', 'ACCESSORIES', 'Accessories', NULL, NULL, 1, 'STORE', True, true, false, False, '', 'UAX-AUD-957188#SN154', now(), now())
) AS v(
  id, name, original_name, category, subcategory, size, price, stock_level, unit,
  track_stock, is_active, archived, needs_review, review_notes, source_ref, created_at, updated_at
)
WHERE NOT EXISTS (
  SELECT 1 FROM public.inventory e
  WHERE e.unit = v.unit::text
    AND lower(e.name) = lower(v.name::text)
    AND e.archived = false
    AND e.source_ref LIKE 'INVENTORY-PDF:%'
)
ON CONFLICT (unit, lower(name), coalesce(size, '')) WHERE archived = false DO UPDATE SET
  original_name = COALESCE(NULLIF(public.inventory.original_name, ''), EXCLUDED.original_name),
  category = COALESCE(NULLIF(public.inventory.category, ''), EXCLUDED.category),
  subcategory = COALESCE(NULLIF(public.inventory.subcategory, ''), EXCLUDED.subcategory),
  stock_level = COALESCE(public.inventory.stock_level, EXCLUDED.stock_level),
  review_notes = COALESCE(NULLIF(public.inventory.review_notes, ''), NULLIF(EXCLUDED.review_notes, '')),
  source_ref = COALESCE(NULLIF(public.inventory.source_ref, ''), EXCLUDED.source_ref),
  updated_at = now()
WHERE public.inventory.original_name IS NULL
   OR public.inventory.original_name = ''
   OR public.inventory.category IS NULL
   OR public.inventory.category = ''
   OR public.inventory.subcategory IS NULL
   OR public.inventory.subcategory = ''
   OR public.inventory.stock_level IS NULL
   OR public.inventory.source_ref IS NULL
   OR public.inventory.source_ref = '';

COMMIT;
