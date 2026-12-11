-- Import Lounge Inventory
-- Source audit ref: UAX-AUD-929831
-- Rows: 290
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
(gen_random_uuid()::text, 'Carta Blanca 750ml', 'CARTA BLANCA 750ML', 'DRINKS', 'Rum', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN1', now(), now()),
(gen_random_uuid()::text, '4th Street Red 750 ml', '4TH STREET RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN2', now(), now()),
(gen_random_uuid()::text, 'Astral Tequila 700ML', 'ASTRAL TEQUILA 700ML', 'DRINKS', 'Tequila', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN3', now(), now()),
(gen_random_uuid()::text, 'African Tea', 'AFRICAN TEA', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN4', now(), now()),
(gen_random_uuid()::text, 'All Season Whiskey 750 ml', 'ALL SEASON WHISKEY 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN5', now(), now()),
(gen_random_uuid()::text, 'Amarula 1ltr', 'AMARULA 1LTR', 'DRINKS', 'Liqueur', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN6', now(), now()),
(gen_random_uuid()::text, 'Amarula 750 ml', 'AMARULA 750 ML', 'DRINKS', 'Liqueur', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN7', now(), now()),
(gen_random_uuid()::text, 'Asconi Red 750 ml', 'ASCONI RED 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN8', now(), now()),
(gen_random_uuid()::text, 'Asconi Strawberry', 'ASCONI STRAWBERRY', 'DRINKS', 'Wine', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN9', now(), now()),
(gen_random_uuid()::text, 'Asconi White 750 ml', 'ASCONI WHITE 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN10', now(), now()),
(gen_random_uuid()::text, 'Baileys Cream 750ml', 'BAILEYS CREAM 750ML', 'DRINKS', 'Liqueur', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN11', now(), now()),
(gen_random_uuid()::text, 'Best Creams', 'BEST CREAMS', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN12', now(), now()),
(gen_random_uuid()::text, 'Bacardi Tot', 'BACARDI TOT', 'DRINKS', 'Rum', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN13', now(), now()),
(gen_random_uuid()::text, 'Bacardi Cata Blanka 750ml', 'BACARDI CATA BLANKA 750ML', 'DRINKS', 'Rum', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN14', now(), now()),
(gen_random_uuid()::text, 'Baileys 375 ml', 'BAILEYS 375 ML', 'DRINKS', 'Liqueur', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN15', now(), now()),
(gen_random_uuid()::text, 'Ballantines 1 Litre', 'BALLANTINES 1 LITRE', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN16', now(), now()),
(gen_random_uuid()::text, 'Ballantines 750 ml', 'BALLANTINES 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN17', now(), now()),
(gen_random_uuid()::text, 'Balozi Lager Can 500ml', 'BALOZI LAGER CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN18', now(), now()),
(gen_random_uuid()::text, 'Balozi Lager', 'BALOZI LAGER', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN19', now(), now()),
(gen_random_uuid()::text, 'Beef 1/2 (dry/wet)', 'BEEF 1/2 (DRY/WET)', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN20', now(), now()),
(gen_random_uuid()::text, 'Beef 1/4 (dry/wet)', 'BEEF 1/4 (DRY/WET)', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN21', now(), now()),
(gen_random_uuid()::text, 'Beef 1kg (dry/wet)', 'BEEF 1KG (DRY/WET)', 'FOOD', 'Main Meals', '1 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN22', now(), now()),
(gen_random_uuid()::text, 'Beef 3/4 (dry/wet)', 'BEEF 3/4 (DRY/WET)', 'FOOD', 'Main Meals', '3/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN23', now(), now()),
(gen_random_uuid()::text, 'Beef Burger', 'BEEF BURGER', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN24', now(), now()),
(gen_random_uuid()::text, 'Black & White 750 ml', 'BLACK & WHITE 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN25', now(), now()),
(gen_random_uuid()::text, 'Black Ice', 'BLACK ICE', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN26', now(), now()),
(gen_random_uuid()::text, 'Black Label Tot', 'BLACK LABEL TOT', 'DRINKS', 'Whisky', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN27', now(), now()),
(gen_random_uuid()::text, 'Black Milo', 'BLACK MILO', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN28', now(), now()),
(gen_random_uuid()::text, 'Black Tea', 'BLACK TEA', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN29', now(), now()),
(gen_random_uuid()::text, 'Bombay Saphire 750ml', 'BOMBAY SAPHIRE 750ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN30', now(), now()),
(gen_random_uuid()::text, 'Bond 7 250ml', 'BOND 7 250ML', 'DRINKS', 'Whisky', '250 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN31', now(), now()),
(gen_random_uuid()::text, 'Bond 7 350 ml', 'BOND 7 350 ML', 'DRINKS', 'Whisky', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN32', now(), now()),
(gen_random_uuid()::text, 'Bond 7 750 ml', 'BOND 7 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN33', now(), now()),
(gen_random_uuid()::text, 'Camino Clear 750ml', 'CAMINO CLEAR 750ML', 'DRINKS', 'Tequila', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN34', now(), now()),
(gen_random_uuid()::text, 'Caprice Assorted 1L', 'CAPRICE ASSORTED 1L', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN35', now(), now()),
(gen_random_uuid()::text, 'Choma Sausage Special', 'CHOMA SAUSAGE SPECIAL', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN36', now(), now()),
(gen_random_uuid()::text, 'Cabbage', 'CABBAGE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN37', now(), now()),
(gen_random_uuid()::text, 'Camino Gold 750 ml', 'CAMINO GOLD 750 ML', 'DRINKS', 'Tequila', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN38', now(), now()),
(gen_random_uuid()::text, 'Camino Gold Tot', 'CAMINO GOLD TOT', 'DRINKS', 'Tequila', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN39', now(), now()),
(gen_random_uuid()::text, 'Captain Morgan 750 ml', 'CAPTAIN MORGAN 750 ML', 'DRINKS', 'Rum', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN40', now(), now()),
(gen_random_uuid()::text, 'Captain Morgan Pit', 'CAPTAIN MORGAN PIT', 'DRINKS', 'Rum', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN41', now(), now()),
(gen_random_uuid()::text, 'Cellar Cask Red 750 ml', 'CELLAR CASK RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN42', now(), now()),
(gen_random_uuid()::text, 'Cellar Cask White 750ml', 'CELLAR CASK WHITE 750ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN43', now(), now()),
(gen_random_uuid()::text, 'Chicken Broiler 1/2', 'CHICKEN BROILER 1/2', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN44', now(), now()),
(gen_random_uuid()::text, 'Chicken Broiler 1/4', 'CHICKEN BROILER 1/4', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN45', now(), now()),
(gen_random_uuid()::text, 'Chicken Broiler 3/4', 'CHICKEN BROILER 3/4', 'FOOD', 'Main Meals', '3/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN46', now(), now()),
(gen_random_uuid()::text, 'Chicken Broiler Full', 'CHICKEN BROILER FULL', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN47', now(), now()),
(gen_random_uuid()::text, 'Chicken Kienyeji 1/2', 'CHICKEN KIENYEJI 1/2', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN48', now(), now()),
(gen_random_uuid()::text, 'Chicken Kienyeji 1/4', 'CHICKEN KIENYEJI 1/4', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN49', now(), now()),
(gen_random_uuid()::text, 'Chicken Kienyeji 3/4', 'CHICKEN KIENYEJI 3/4', 'FOOD', 'Main Meals', '3/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN50', now(), now())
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
(gen_random_uuid()::text, 'Chicken Kienyeji Full', 'CHICKEN KIENYEJI FULL', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN51', now(), now()),
(gen_random_uuid()::text, 'Chicken Wings 6pcs', 'CHICKEN WINGS 6PCS', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN52', now(), now()),
(gen_random_uuid()::text, 'Chips Masala', 'CHIPS MASALA', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN53', now(), now()),
(gen_random_uuid()::text, 'Chips Plain', 'CHIPS PLAIN', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN54', now(), now()),
(gen_random_uuid()::text, 'Chips Quisinne', 'CHIPS QUISINNE', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN55', now(), now()),
(gen_random_uuid()::text, 'Choma Sausage', 'CHOMA SAUSAGE', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN56', now(), now()),
(gen_random_uuid()::text, 'Coffee Black', 'COFFEE BLACK', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN57', now(), now()),
(gen_random_uuid()::text, 'Corona Extra', 'CORONA EXTRA', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN58', now(), now()),
(gen_random_uuid()::text, 'Dawa', 'DAWA', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN59', now(), now()),
(gen_random_uuid()::text, 'Dawa With Extra Honey', 'DAWA WITH EXTRA HONEY', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN60', now(), now()),
(gen_random_uuid()::text, 'Delmonte Juice', 'DELMONTE JUICE', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN61', now(), now()),
(gen_random_uuid()::text, 'Desperados', 'DESPERADOS', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN62', now(), now()),
(gen_random_uuid()::text, 'Don Julio', 'DON JULIO', 'DRINKS', 'Tequila', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN63', now(), now()),
(gen_random_uuid()::text, 'Drostdy Hof Red 750 ml', 'DROSTDY HOF RED 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN64', now(), now()),
(gen_random_uuid()::text, 'Drostdy Hof White 750 ml', 'DROSTDY HOF WHITE 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN65', now(), now()),
(gen_random_uuid()::text, 'Dunhill 1s', 'DUNHILL 1S', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN66', now(), now()),
(gen_random_uuid()::text, 'Dunhill Cigaretes Packet', 'DUNHILL CIGARETES PACKET', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN67', now(), now()),
(gen_random_uuid()::text, 'Eggs Scrambled', 'EGGS SCRAMBLED', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN68', now(), now()),
(gen_random_uuid()::text, 'Fourth Street White Wine Per Gl', 'FOUTH STREET WHITE WINE PER GL...', 'DRINKS', 'Wine', NULL, NULL, NULL, 'LOUNGE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''FOUTH STREET WHITE WINE PER GL...'' to ''FOURTH STREET WHITE WINE PER GL''', 'UAX-AUD-929831#SN69', now(), now()),
(gen_random_uuid()::text, 'Fourth Street White 750 ml', 'FOUTH STREET WHITE 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''FOUTH STREET WHITE 750 ML'' to ''FOURTH STREET WHITE 750 ML''', 'UAX-AUD-929831#SN70', now(), now()),
(gen_random_uuid()::text, 'Fried Egg', 'FRIED EGG', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN71', now(), now()),
(gen_random_uuid()::text, 'Famous Grouse 750 ml', 'FAMOUS GROUSE 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN72', now(), now()),
(gen_random_uuid()::text, 'Fish Whole Tilapia', 'FISH WHOLE TILAPIA', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN73', now(), now()),
(gen_random_uuid()::text, 'Four Cousins Red 750 ml', 'FOUR COUSINS RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN74', now(), now()),
(gen_random_uuid()::text, 'Four Cousins White 750 ml', 'FOUR COUSINS WHITE 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN75', now(), now()),
(gen_random_uuid()::text, 'Frontera Chardy 750 ml', 'FRONTERA CHARDY 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN76', now(), now()),
(gen_random_uuid()::text, 'Frontera Harvest 750 ml', 'FRONTERA HARVEST 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN77', now(), now()),
(gen_random_uuid()::text, 'Frontera Red 750 ml', 'FRONTERA RED 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN78', now(), now()),
(gen_random_uuid()::text, 'Gordon Dry Gn 350ml', 'GORDON DRY GN 350ML', 'DRINKS', 'Gin', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN79', now(), now()),
(gen_random_uuid()::text, 'Grants 1 L', 'GRANTS 1 L', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN80', now(), now()),
(gen_random_uuid()::text, 'Gilbey''s 325 ml', 'GILBEYS 325 ML', 'DRINKS', 'Gin', '325 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''GILBEYS 325 ML'' to ''GILBEY''S 325 ML''', 'UAX-AUD-929831#SN81', now(), now()),
(gen_random_uuid()::text, 'Gilbey''s Gin 750 ml', 'GILBEYS GIN 750 ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''GILBEYS GIN 750 ML'' to ''GILBEY''S GIN 750 ML''', 'UAX-AUD-929831#SN82', now(), now()),
(gen_random_uuid()::text, 'Gilbey''s Gin Tot', 'GILBEYS GIN TOT', 'DRINKS', 'Gin', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''GILBEYS GIN TOT'' to ''GILBEY''S GIN TOT''', 'UAX-AUD-929831#SN83', now(), now()),
(gen_random_uuid()::text, 'Gilbey''s Tot', 'GILBEYS TOT', 'DRINKS', 'Gin', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''GILBEYS TOT'' to ''GILBEY''S TOT''', 'UAX-AUD-929831#SN84', now(), now()),
(gen_random_uuid()::text, 'Glen Fiddich 12yrs', 'GLEN FIDDICH 12YRS', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN85', now(), now()),
(gen_random_uuid()::text, 'Glen Fiddich 15yrs', 'GLEN FIDDICH 15YRS', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN86', now(), now()),
(gen_random_uuid()::text, 'Glen Fiddich 18yrs', 'GLEN FIDDICH 18YRS', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN87', now(), now()),
(gen_random_uuid()::text, 'Gordons Dry Gin 1 Litre', 'GORDONS DRY GIN 1 LITRE', 'DRINKS', 'Gin', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN88', now(), now()),
(gen_random_uuid()::text, 'Gordons Dry Gin 750 ml', 'GORDONS DRY GIN 750 ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN89', now(), now()),
(gen_random_uuid()::text, 'Gordons Gin & Tonic', 'GORDONS GIN & TONIC', 'DRINKS', 'Gin', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN90', now(), now()),
(gen_random_uuid()::text, 'Gordons Pink', 'GORDONS PINK', 'DRINKS', 'Gin', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN91', now(), now()),
(gen_random_uuid()::text, 'Gordons Pink 750 ml', 'GORDONS PINK 750 ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN92', now(), now()),
(gen_random_uuid()::text, 'Grant''s 350 ml', 'GRANT''S 350 ML', 'DRINKS', 'Beverages', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN93', now(), now()),
(gen_random_uuid()::text, 'Grant''s 750 ml', 'GRANT''S 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN94', now(), now()),
(gen_random_uuid()::text, 'Guinness', 'GUINNESS', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN95', now(), now()),
(gen_random_uuid()::text, 'Guinness Can', 'GUINNESS CAN', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN96', now(), now()),
(gen_random_uuid()::text, 'Honey 25grams', 'HONEY 25GRAMS', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN97', now(), now()),
(gen_random_uuid()::text, 'Hunters Choice 750 ml', 'HUNTERS CHOICE 750 ML', 'DRINKS', 'Beers & Ciders', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN98', now(), now()),
(gen_random_uuid()::text, 'Heineken Bottle', 'HEINEKEN BOTTLE', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN99', now(), now()),
(gen_random_uuid()::text, 'Heineken Can', 'HEINEKEN CAN', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN100', now(), now())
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
(gen_random_uuid()::text, 'Hennessy Vs 1ltr', 'HENNESSEY VS 1LTR', 'DRINKS', 'Cognac & Brandy', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''HENNESSEY VS 1LTR'' to ''HENNESSY VS 1LTR''', 'UAX-AUD-929831#SN101', now(), now()),
(gen_random_uuid()::text, 'Hennessy Vs 700ML', 'HENNESSEY VS 700ML', 'DRINKS', 'Cognac & Brandy', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''HENNESSEY VS 700ML'' to ''HENNESSY VS 700ML''', 'UAX-AUD-929831#SN102', now(), now()),
(gen_random_uuid()::text, 'Hennessy 1 Litre', 'HENNESSY 1 LITRE', 'DRINKS', 'Cognac & Brandy', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN103', now(), now()),
(gen_random_uuid()::text, 'Hennessy Special Edition Lebro', 'HENNESSY SPECIAL EDITION LEBRO...', 'DRINKS', 'Cognac & Brandy', NULL, NULL, NULL, 'LOUNGE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''HENNESSY SPECIAL EDITION LEBRO...'' to ''HENNESSY SPECIAL EDITION LEBRO''', 'UAX-AUD-929831#SN104', now(), now()),
(gen_random_uuid()::text, 'Hennessy VSOP 700ML', 'HENNESSY VSOP 700ML', 'DRINKS', 'Cognac & Brandy', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN105', now(), now()),
(gen_random_uuid()::text, 'Hot Dogs', 'HOT DOGS', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN106', now(), now()),
(gen_random_uuid()::text, 'Hunters Choice 375 ml', 'HUNTERS CHOICE 375 ML', 'DRINKS', 'Beers & Ciders', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN107', now(), now()),
(gen_random_uuid()::text, 'Hunters Dry', 'HUNTERS DRY', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN108', now(), now()),
(gen_random_uuid()::text, 'Hunters Gold', 'HUNTERS GOLD', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN109', now(), now()),
(gen_random_uuid()::text, 'J.d 1 Litre', 'J.D 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN110', now(), now()),
(gen_random_uuid()::text, 'J.d 375 ml', 'J.D 375 ML', 'DRINKS', 'Beverages', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN111', now(), now()),
(gen_random_uuid()::text, 'J.d Fire 1 Litre', 'J.D FIRE 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN112', now(), now()),
(gen_random_uuid()::text, 'J.d Honey 1 Litre', 'J.D HONEY 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN113', now(), now()),
(gen_random_uuid()::text, 'J.w Black 1 Litre', 'J.W BLACK 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN114', now(), now()),
(gen_random_uuid()::text, 'J.w Black 375 ml', 'J.W BLACK 375 ML', 'DRINKS', 'Beverages', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN115', now(), now()),
(gen_random_uuid()::text, 'J.w Double Black 1 Litre', 'J.W DOUBLE BLACK 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN116', now(), now()),
(gen_random_uuid()::text, 'J.w Green Label 700 ml', 'J.W GREEN LABEL 700 ML', 'DRINKS', 'Beverages', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN117', now(), now()),
(gen_random_uuid()::text, 'J.w Red 350ml', 'J.W RED 350ML', 'DRINKS', 'Beverages', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN118', now(), now()),
(gen_random_uuid()::text, 'J.w Red 750 ml', 'J.W RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN119', now(), now()),
(gen_random_uuid()::text, 'Jack Daniels 375ML', 'JACK DANIELS 375ML', 'DRINKS', 'Whisky', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN120', now(), now()),
(gen_random_uuid()::text, 'Jose Cuervo Gold 1L', 'JOSE CUERVO GOLD 1L', 'DRINKS', 'Tequila', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN121', now(), now()),
(gen_random_uuid()::text, 'Jack Daniels 1 L', 'JACK DANIELS 1 L', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN122', now(), now()),
(gen_random_uuid()::text, 'Jack Daniels 750 ml', 'JACK DANIELS 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN123', now(), now()),
(gen_random_uuid()::text, 'Jack Daniels Tot', 'JACK DANIELS TOT', 'DRINKS', 'Whisky', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN124', now(), now()),
(gen_random_uuid()::text, 'Jagermeister 750ml', 'JAGGMISTER 750ML', 'DRINKS', 'Liqueur', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JAGGMISTER 750ML'' to ''JAGERMEISTER 750ML''', 'UAX-AUD-929831#SN125', now(), now()),
(gen_random_uuid()::text, 'Jameson 1 Litre', 'JAMESON 1 LITRE', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN126', now(), now()),
(gen_random_uuid()::text, 'Jameson 350 ml', 'JAMESON 350 ML', 'DRINKS', 'Whisky', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN127', now(), now()),
(gen_random_uuid()::text, 'Jameson 750 ml', 'JAMESON 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN128', now(), now()),
(gen_random_uuid()::text, 'Jameson Black Barrel 750ml', 'JAMESON BLACK BARREL 750ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN129', now(), now()),
(gen_random_uuid()::text, 'Jim Beam 750ml', 'JIM BEAM 750ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN130', now(), now()),
(gen_random_uuid()::text, 'Jim Beam Honey 1ltr', 'JIM BEAM HONEY 1LTR', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN131', now(), now()),
(gen_random_uuid()::text, 'Jinro 350ml', 'JINRO 350ML', 'DRINKS', 'Beverages', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN132', now(), now()),
(gen_random_uuid()::text, 'John Bar Black 1 Litre', 'JOHN BAR BLACK 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN133', now(), now()),
(gen_random_uuid()::text, 'John Bar Black 750 ml', 'JOHN BAR BLACK 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN134', now(), now()),
(gen_random_uuid()::text, 'John Bar Red 1 Litre', 'JOHN BAR RED 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN135', now(), now()),
(gen_random_uuid()::text, 'John Bar Red 750 ml', 'JOHN BAR RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN136', now(), now()),
(gen_random_uuid()::text, 'Johnnie Walker 375ML', 'JOHNNIE WALKER 375ML', 'DRINKS', 'Whisky', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN137', now(), now()),
(gen_random_uuid()::text, 'Johnnie Walker Red 375 ml', 'JOHNNIE WALKER RED 375 ML', 'DRINKS', 'Whisky', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN138', now(), now()),
(gen_random_uuid()::text, 'Johnnie Walker Black 750 ml', 'JOHNNIE WALKER BLACK 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN139', now(), now()),
(gen_random_uuid()::text, 'Johnnie Walker Blonde 750ml', 'JOHNNIE WALKER BLONDE 750ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN140', now(), now()),
(gen_random_uuid()::text, 'Jose Cuervo Gold 750 ml', 'JOSE CUERVO GOLD 750 ML', 'DRINKS', 'Tequila', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN141', now(), now()),
(gen_random_uuid()::text, 'Jose Cuervo Silver 750 ml', 'JOSE CUERVO SILVER 750 ML', 'DRINKS', 'Tequila', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN142', now(), now()),
(gen_random_uuid()::text, 'Jose Cuervo Gold Tot', 'JOSE QUAVO GOLD TOT', 'DRINKS', 'Tequila', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JOSE QUAVO GOLD TOT'' to ''JOSE CUERVO GOLD TOT''', 'UAX-AUD-929831#SN143', now(), now()),
(gen_random_uuid()::text, 'Jagermeister 1 Litre', 'JÄGERMEISTER 1 LITRE', 'DRINKS', 'Liqueur', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JÄGERMEISTER 1 LITRE'' to ''JAGERMEISTER 1 LITRE''', 'UAX-AUD-929831#SN144', now(), now()),
(gen_random_uuid()::text, 'Jagermeister 700 ml', 'JÄGERMEISTER 700 ML', 'DRINKS', 'Liqueur', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JÄGERMEISTER 700 ML'' to ''JAGERMEISTER 700 ML''', 'UAX-AUD-929831#SN145', now(), now()),
(gen_random_uuid()::text, 'K.o Cider Bottle', 'K.O CIDER BOTTLE', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN146', now(), now()),
(gen_random_uuid()::text, 'K.o Cider Can 330ml', 'K.O CIDER CAN 330ML', 'DRINKS', 'Beverages', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN147', now(), now()),
(gen_random_uuid()::text, 'Kachumbari', 'KACHUMBARI', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN148', now(), now()),
(gen_random_uuid()::text, 'Keringet 1 Litre', 'KERINGET 1 LITRE', 'DRINKS', 'Soft Drinks & Water', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN149', now(), now()),
(gen_random_uuid()::text, 'Keringet Sparkling 1 Litre', 'KERINGET SPARKLING 1 LITRE', 'DRINKS', 'Soft Drinks & Water', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN150', now(), now())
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
(gen_random_uuid()::text, 'Kienyeji Plain', 'KIENYEJI PLAIN', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN151', now(), now()),
(gen_random_uuid()::text, 'Kienyeji Special', 'KIENYEJI SPECIAL', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN152', now(), now()),
(gen_random_uuid()::text, 'Kizomba 1/2 Mutton', 'KIZOMBA 1/2 MUTTON', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN153', now(), now()),
(gen_random_uuid()::text, 'Kizomba Beef 1/2kg', 'KIZOMBA BEEF 1/2KG', 'FOOD', 'Main Meals', '2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN154', now(), now()),
(gen_random_uuid()::text, 'Kizomba Beef 1/4', 'KIZOMBA BEEF 1/4', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN155', now(), now()),
(gen_random_uuid()::text, 'Kizomba Beef 1kg', 'KIZOMBA BEEF 1KG', 'FOOD', 'Main Meals', '1 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN156', now(), now()),
(gen_random_uuid()::text, 'Kuku Bahati', 'KUKU BAHATI', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN157', now(), now()),
(gen_random_uuid()::text, 'Lemonade', 'LEMONADE', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN158', now(), now()),
(gen_random_uuid()::text, 'Lime Juice', 'LIME JUICE', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN159', now(), now()),
(gen_random_uuid()::text, 'Managu', 'MANAGU', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN160', now(), now()),
(gen_random_uuid()::text, 'Manyatta Can 330ml', 'MANYATTA CAN 330ML', 'DRINKS', 'Beverages', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN161', now(), now()),
(gen_random_uuid()::text, 'Matoke', 'MATOKE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN162', now(), now()),
(gen_random_uuid()::text, 'Malibu 1 Litre', 'MALIBU 1 LITRE', 'DRINKS', 'Rum', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN163', now(), now()),
(gen_random_uuid()::text, 'Malibu 750 ml', 'MALIBU 750 ML', 'DRINKS', 'Rum', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN164', now(), now()),
(gen_random_uuid()::text, 'Malibu Tot', 'MALIBU TOT', 'DRINKS', 'Rum', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN165', now(), now()),
(gen_random_uuid()::text, 'Manyatta Btl', 'MANYATTA BTL', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN166', now(), now()),
(gen_random_uuid()::text, 'Martell Blue Swift', 'MARTELL BLUE SWIFT', 'DRINKS', 'Cognac & Brandy', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN167', now(), now()),
(gen_random_uuid()::text, 'Martell V.s 1 Litre', 'MARTELL V.S 1 LITRE', 'DRINKS', 'Cognac & Brandy', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN168', now(), now()),
(gen_random_uuid()::text, 'Martell V.s 750 ml', 'MARTELL V.S 750 ML', 'DRINKS', 'Cognac & Brandy', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN169', now(), now()),
(gen_random_uuid()::text, 'Martell V.s.o.p 750 ml', 'MARTELL V.S.O.P 750 ML', 'DRINKS', 'Cognac & Brandy', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN170', now(), now()),
(gen_random_uuid()::text, 'Martell V.sop 1 Litre', 'MARTELL V.SOP 1 LITRE', 'DRINKS', 'Cognac & Brandy', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN171', now(), now()),
(gen_random_uuid()::text, 'Monster Energy Drink 330ml', 'MONSTER ENERGY DRINK 330ML', 'DRINKS', 'Energy Drinks', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN172', now(), now()),
(gen_random_uuid()::text, 'Mucho Mas Red 700 ml', 'MUCHO MAS RED 700 ML', 'DRINKS', 'Beverages', '700 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN173', now(), now()),
(gen_random_uuid()::text, 'Mucho Mas Sp 750 ml', 'MUCHO MAS SP 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN174', now(), now()),
(gen_random_uuid()::text, 'Mushed Potatoes', 'MUSHED POTATOES', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN175', now(), now()),
(gen_random_uuid()::text, 'Mutton 1/2 (dry/wet)', 'MUTTON 1/2 (DRY/WET)', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN176', now(), now()),
(gen_random_uuid()::text, 'Mutton 1/4 (dry/wet)', 'MUTTON 1/4 (DRY/WET)', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN177', now(), now()),
(gen_random_uuid()::text, 'Mutton 1kg (dry/wet)', 'MUTTON 1KG (DRY/WET)', 'FOOD', 'Main Meals', '1 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN178', now(), now()),
(gen_random_uuid()::text, 'Mutton 3/4 (dry/wet)', 'MUTTON 3/4 (DRY/WET)', 'FOOD', 'Main Meals', '3/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN179', now(), now()),
(gen_random_uuid()::text, 'Pilsner Can 500ml', 'PILSNER CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN180', now(), now()),
(gen_random_uuid()::text, 'Potato Wedge', 'POTATO WEDGE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN181', now(), now()),
(gen_random_uuid()::text, 'Pallmol Cigaretes Packet', 'PALLMOL CIGARETES PACKET', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN182', now(), now()),
(gen_random_uuid()::text, 'Pilau', 'PILAU', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN183', now(), now()),
(gen_random_uuid()::text, 'Pilsner Btl', 'PILSNER BTL', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN184', now(), now()),
(gen_random_uuid()::text, 'Plain Rice', 'PLAIN RICE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN185', now(), now()),
(gen_random_uuid()::text, 'Pork 1/2 (dry/wet)', 'PORK 1/2 (DRY/WET)', 'FOOD', 'Main Meals', '1/2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN186', now(), now()),
(gen_random_uuid()::text, 'Pork 1/4 (dry/wet)', 'PORK 1/4 (DRY/WET)', 'FOOD', 'Main Meals', '1/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN187', now(), now()),
(gen_random_uuid()::text, 'Pork 1kg (dry/wet)', 'PORK 1KG (DRY/WET)', 'FOOD', 'Main Meals', '1 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN188', now(), now()),
(gen_random_uuid()::text, 'Pork 3/4 (dry/wet)', 'PORK 3/4 (DRY/WET)', 'FOOD', 'Main Meals', '3/4 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN189', now(), now()),
(gen_random_uuid()::text, 'Potatoe Saute', 'POTATOE SAUTE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN190', now(), now()),
(gen_random_uuid()::text, 'Predator', 'PREDATOR', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN191', now(), now()),
(gen_random_uuid()::text, 'Prosecco', 'PROSECCO', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN192', now(), now()),
(gen_random_uuid()::text, 'Remy Martin', 'REMY MARTIN', 'DRINKS', 'Cognac & Brandy', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN193', now(), now()),
(gen_random_uuid()::text, 'Royal Circle 1L', 'ROYAL CIRCLE 1L', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN194', now(), now()),
(gen_random_uuid()::text, 'Redbull Can 250ml', 'REDBULL CAN 250ML', 'DRINKS', 'Beverages', '250 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN195', now(), now()),
(gen_random_uuid()::text, 'Richot 750ml', 'RICHOT 750ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '; Has duplicate at S/N 288 (merged)', 'UAX-AUD-929831#SN196', now(), now()),
(gen_random_uuid()::text, 'Roast Potatoes', 'ROAST POTATOES', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN197', now(), now()),
(gen_random_uuid()::text, 'Robertson Red 750 ml', 'ROBERTSON RED 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN198', now(), now()),
(gen_random_uuid()::text, 'Robertson White 750 ml', 'ROBERTSON WHITE 750 ML', 'DRINKS', 'Wine', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN199', now(), now()),
(gen_random_uuid()::text, 'Rosso Nobile Red 750 ml', 'ROSSO NOBILE RED 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN200', now(), now())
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
(gen_random_uuid()::text, 'Rosso Nobile White 750 ml', 'ROSSO NOBILE WHITE 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN201', now(), now()),
(gen_random_uuid()::text, 'Rothmans 1s', 'ROTHMANS 1S', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN202', now(), now()),
(gen_random_uuid()::text, 'Rothmans Cigaretes', 'ROTHMANS CIGARETES', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN203', now(), now()),
(gen_random_uuid()::text, 'Royal Circle 750 ml', 'ROYAL CIRCLE 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN204', now(), now()),
(gen_random_uuid()::text, 'Samosa', 'SAMOSA', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '; Has duplicate at S/N 215 (merged)', 'UAX-AUD-929831#SN205', now(), now()),
(gen_random_uuid()::text, 'Samosa Special', 'SAMOSA SPECIAL', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '; Has duplicate at S/N 216 (merged)', 'UAX-AUD-929831#SN206', now(), now()),
(gen_random_uuid()::text, 'Sausage', 'SAUSAGE', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '; Has duplicate at S/N 217 (merged)', 'UAX-AUD-929831#SN207', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Black Ice Can 330ml', 'SMIRNOFF BLACK ICE CAN 330ML', 'DRINKS', 'Beers & Ciders', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN208', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Black Ice B', 'SMIRNOFF BLACK ICE B', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN209', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Guarana 330ml', 'SMIRNOFF GUARANA 330ML', 'DRINKS', 'Vodka', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN210', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Ice Pineapple Punch B', 'SMIRNOFF ICE PINEAPPLE PUNCH B', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN211', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Pineapple Punch Can 3', 'SMIRNOFF PINEAPPLE PUNCH CAN 3...', 'DRINKS', 'Vodka', NULL, NULL, NULL, 'LOUNGE', True, true, false, True, 'Name truncated in source PDF (...); Fixed typos from ''SMIRNOFF PINEAPPLE PUNCH CAN 3...'' to ''SMIRNOFF PINEAPPLE PUNCH CAN 3''', 'UAX-AUD-929831#SN212', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Ice Raspberry Can', 'SMIRNOFF ICE RASPBERRY CAN', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN213', now(), now()),
(gen_random_uuid()::text, 'Snap Can 330ml', 'SNAP CAN 330ML', 'DRINKS', 'Beverages', '330 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN214', now(), now()),
(gen_random_uuid()::text, 'Sausage Special', 'SAUSAGE SPECIAL', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN218', now(), now()),
(gen_random_uuid()::text, 'Savanna', 'SAVANNA', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN219', now(), now()),
(gen_random_uuid()::text, 'Scottish Leader 750 ml', 'SCOTTISH LEADER 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN220', now(), now()),
(gen_random_uuid()::text, 'Sheridans 750 ml', 'SHERIDANS 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN221', now(), now()),
(gen_random_uuid()::text, 'Sheridans Tot', 'SHERIDANS TOT', 'DRINKS', 'Beverages', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN222', now(), now()),
(gen_random_uuid()::text, 'Singleton 12yrs', 'SINGLETON 12YRS', 'DRINKS', 'Whisky', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN223', now(), now()),
(gen_random_uuid()::text, 'Singleton 15yrs', 'SINGLETON 15YRS', 'DRINKS', 'Whisky', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN224', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Red Vodka Tot', 'SMINORFF RED VODKA TOT', 'DRINKS', 'Vodka', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''SMINORFF RED VODKA TOT'' to ''SMIRNOFF RED VODKA TOT''', 'UAX-AUD-929831#SN225', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Red 1 Litre', 'SMIRNOFF RED 1 LITRE', 'DRINKS', 'Vodka', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN226', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Red 350 ml', 'SMIRNOFF RED 350 ML', 'DRINKS', 'Vodka', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN227', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Red 750 ml', 'SMIRNOFF RED 750 ML', 'DRINKS', 'Vodka', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN228', now(), now()),
(gen_random_uuid()::text, 'Smokie', 'SMOKIE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN229', now(), now()),
(gen_random_uuid()::text, 'Smokie Special', 'SMOKIE SPECIAL', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN230', now(), now()),
(gen_random_uuid()::text, 'Snap B', 'SNAP B', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN231', now(), now()),
(gen_random_uuid()::text, 'Soda Bottle', 'SODA BOTTLE', 'DRINKS', 'Soft Drinks & Water', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN232', now(), now()),
(gen_random_uuid()::text, 'Soda Pep', 'SODA PEP', 'DRINKS', 'Soft Drinks & Water', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN233', now(), now()),
(gen_random_uuid()::text, 'Southern Comfort 1 Litre', 'SOUTHERN COMFORT 1 LITRE', 'DRINKS', 'Beverages', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN234', now(), now()),
(gen_random_uuid()::text, 'Southern Comfort 750 ml', 'SOUTHERN COMFORT 750 ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN235', now(), now()),
(gen_random_uuid()::text, 'Special Coffee', 'SPECIAL COFFEE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN236', now(), now()),
(gen_random_uuid()::text, 'Special Tea', 'SPECIAL TEA', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN237', now(), now()),
(gen_random_uuid()::text, 'Spinach Staff', 'SPINACH STAFF', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN238', now(), now()),
(gen_random_uuid()::text, 'Staff Chips', 'STAFF CHIPS', 'FOOD', 'Fast Food / Bites', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN239', now(), now()),
(gen_random_uuid()::text, 'Tanqueray Lime 750 ml', 'TANQUERAY LIME 750 ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN240', now(), now()),
(gen_random_uuid()::text, 'Tanqueray No Ten 750 ml', 'TANQUERAY NO TEN 750 ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN241', now(), now()),
(gen_random_uuid()::text, 'Tanqueray Sevilla 1 Litre', 'TANQUERAY SEVILLA 1 LITRE', 'DRINKS', 'Gin', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN242', now(), now()),
(gen_random_uuid()::text, 'Tanqueray Rangpur 1ltr', 'TANQUERY RANGPUR 1LTR', 'DRINKS', 'Gin', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''TANQUERY RANGPUR 1LTR'' to ''TANQUERAY RANGPUR 1LTR''', 'UAX-AUD-929831#SN243', now(), now()),
(gen_random_uuid()::text, 'Tanqueray Rangpur Lime 750ml', 'TANQUERY RANGPUR LIME 750ML', 'DRINKS', 'Gin', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''TANQUERY RANGPUR LIME 750ML'' to ''TANQUERAY RANGPUR LIME 750ML''', 'UAX-AUD-929831#SN244', now(), now()),
(gen_random_uuid()::text, 'Three Barrels 1ltr', 'THREE BARRELS 1LTR', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN245', now(), now()),
(gen_random_uuid()::text, 'Tonic Water', 'TONIC WATER', 'DRINKS', 'Soft Drinks & Water', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN246', now(), now()),
(gen_random_uuid()::text, 'Tuborg Green', 'TUBORG GREEN', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN247', now(), now()),
(gen_random_uuid()::text, 'Tullamore Dew', 'TULLAMORE DEW', 'DRINKS', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN248', now(), now()),
(gen_random_uuid()::text, 'Tumbukiza 1/2kg', 'TUMBUKIZA 1/2KG', 'FOOD', 'Main Meals', '2 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN249', now(), now()),
(gen_random_uuid()::text, 'Tumbukiza 1kg', 'TUMBUKIZA 1KG', 'FOOD', 'Main Meals', '1 KG', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN250', now(), now()),
(gen_random_uuid()::text, 'Tusker Cider', 'TUSKER CIDER', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN251', now(), now()),
(gen_random_uuid()::text, 'Tusker Cider Can 500ml', 'TUSKER CIDER CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN252', now(), now()),
(gen_random_uuid()::text, 'Tusker Lager', 'TUSKER LAGER', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN253', now(), now())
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
(gen_random_uuid()::text, 'Tusker Lager Can 500ml', 'TUSKER LAGER CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN254', now(), now()),
(gen_random_uuid()::text, 'Tusker Lite Beer', 'TUSKER LITE BEER', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN255', now(), now()),
(gen_random_uuid()::text, 'Tusker Lite Can 500ml', 'TUSKER LITE CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN256', now(), now()),
(gen_random_uuid()::text, 'Tusker Malt', 'TUSKER MALT', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN257', now(), now()),
(gen_random_uuid()::text, 'Tusker Malt Can 500ml', 'TUSKER MALT CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN258', now(), now()),
(gen_random_uuid()::text, 'Ugali', 'UGALI', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN259', now(), now()),
(gen_random_uuid()::text, 'Ugali Staff', 'UGALI STAFF', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN260', now(), now()),
(gen_random_uuid()::text, 'Urban Water', 'URBAN WATER', 'DRINKS', 'Soft Drinks & Water', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN261', now(), now()),
(gen_random_uuid()::text, 'Vat 69 1 Litre', 'VAT 69 1 LITRE', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN262', now(), now()),
(gen_random_uuid()::text, 'Vat 69 350 ml', 'VAT 69 350 ML', 'DRINKS', 'Whisky', '350 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN263', now(), now()),
(gen_random_uuid()::text, 'Vat 69 750 ml', 'VAT 69 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN264', now(), now()),
(gen_random_uuid()::text, 'Viceroy 375ML', 'VICEROY 375ML', 'DRINKS', 'Cognac & Brandy', '375 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN265', now(), now()),
(gen_random_uuid()::text, 'Viceroy 750ml', 'VICEROY 750ML', 'DRINKS', 'Cognac & Brandy', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN266', now(), now()),
(gen_random_uuid()::text, 'Woosh 15000 Puffs', 'WOOSH 15000 PUFFS', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN267', now(), now()),
(gen_random_uuid()::text, 'Woosh 1800 Puffs', 'WOOSH 1800 PUFFS', 'OTHER', 'Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN268', now(), now()),
(gen_random_uuid()::text, 'Woosh Vape 9000 Puffs Assorted', 'WOOSH VAPE 9000 PUFFS ASSORTED', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN269', now(), now()),
(gen_random_uuid()::text, 'White Cap Crisp', 'WHITE CAP CRISP', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN270', now(), now()),
(gen_random_uuid()::text, 'White Cap Lager', 'WHITE CAP LAGER', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN271', now(), now()),
(gen_random_uuid()::text, 'White Cap Lager Can 500ml', 'WHITE CAP LAGER CAN 500ML', 'DRINKS', 'Beers & Ciders', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN272', now(), now()),
(gen_random_uuid()::text, 'White Cofee', 'WHITE COFEE', 'DRINKS', 'Hot Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''WHITE COFEE'' to ''WHITE COFFEE''', 'UAX-AUD-929831#SN273', now(), now()),
(gen_random_uuid()::text, 'White Coffee', 'WHITE COFFEE', 'FOOD', 'Main Meals', NULL, NULL, NULL, 'LOUNGE', True, true, false, True, 'Inferred category FOOD (Hot Beverages)', 'UAX-AUD-929831#SN274', now(), now()),
(gen_random_uuid()::text, 'William Lawson''s 750 ml', 'WILLIAM LAWSON''S 750 ML', 'DRINKS', 'Whisky', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN275', now(), now()),
(gen_random_uuid()::text, 'Wine Per Glass', 'WINE PER GLASS', 'DRINKS', 'Wine', 'GLASS', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN276', now(), now()),
(gen_random_uuid()::text, 'Black & White 1 L', 'BLACK & WHITE 1 L', 'DRINKS', 'Whisky', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN277', now(), now()),
(gen_random_uuid()::text, 'Black Coffee', 'BLACK COFEE', 'DRINKS', 'Hot Beverages', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''BLACK COFEE'' to ''BLACK COFFEE''', 'UAX-AUD-929831#SN278', now(), now()),
(gen_random_uuid()::text, 'Camino Clear Tot', 'CAMINO CLEAR TOT', 'DRINKS', 'Tequila', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, True, 'Inferred category DRINKS', 'UAX-AUD-929831#SN279', now(), now()),
(gen_random_uuid()::text, 'Drostdy Hof Wine Per Glass', 'DROSTDY HOLF WINE PER GLASS', 'DRINKS', 'Wine', 'GLASS', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''DROSTDY HOLF WINE PER GLASS'' to ''DROSTDY HOF WINE PER GLASS''', 'UAX-AUD-929831#SN280', now(), now()),
(gen_random_uuid()::text, 'Dunhill Double Switch', 'DUBHILL DOUBLE SWITCH', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''DUBHILL DOUBLE SWITCH'' to ''DUNHILL DOUBLE SWITCH''', 'UAX-AUD-929831#SN281', now(), now()),
(gen_random_uuid()::text, 'Dunhill Single Switch', 'DUNHILL SINGLE SWITCH', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN282', now(), now()),
(gen_random_uuid()::text, 'Jagermeister Tot', 'JAGGER MEISTER TOT', 'DRINKS', 'Liqueur', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JAGGER MEISTER TOT'' to ''JAGERMEISTER TOT''', 'UAX-AUD-929831#SN283', now(), now()),
(gen_random_uuid()::text, 'Jose Silver Tot', 'JOSE SILVER TOT', 'DRINKS', 'Beverages', 'TOT', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN284', now(), now()),
(gen_random_uuid()::text, 'Jose Cuervo Silver 1L', 'JOSE CUEVO SILVER 1L', 'DRINKS', 'Tequila', '1 L', NULL, NULL, 'LOUNGE', True, true, false, False, 'Fixed typos from ''JOSE CUEVO SILVER 1L'' to ''JOSE CUERVO SILVER 1L''', 'UAX-AUD-929831#SN285', now(), now()),
(gen_random_uuid()::text, 'Milk 500ml', 'MILK 500ML', 'DRINKS', 'Beverages', '500 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN286', now(), now()),
(gen_random_uuid()::text, 'Mucho Mas 750ml', 'MUCHO MAS 750ML', 'DRINKS', 'Beverages', '750 ML', NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN287', now(), now()),
(gen_random_uuid()::text, 'Rothmans Of London', 'ROTHMANS OF LONDON', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN289', now(), now()),
(gen_random_uuid()::text, 'Smirnoff Ice Raspberry Bottle', 'SMIRNOFF ICE RASPBERRY BOTTLE', 'DRINKS', 'Beers & Ciders', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN290', now(), now()),
(gen_random_uuid()::text, 'Take Away Tin', 'TAKE AWAY TIN', 'OTHER', 'Beverages', NULL, NULL, NULL, 'LOUNGE', False, true, false, True, 'POS charge / non-stock item; Non-stock / POS charge item (track_stock=false)', 'UAX-AUD-929831#SN291', now(), now()),
(gen_random_uuid()::text, 'Vape Woosh', 'VAPE WOOSH', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN293', now(), now()),
(gen_random_uuid()::text, 'Wine Glass', 'WINE GLASS', 'OTHER', 'Wine', 'GLASS', NULL, NULL, 'LOUNGE', False, true, false, True, 'POS charge / non-stock item; Non-stock / POS charge item (track_stock=false)', 'UAX-AUD-929831#SN294', now(), now()),
(gen_random_uuid()::text, 'Woosh 1500 5.8', 'WOOSH 1500 5.8', 'TOBACCO', 'Tobacco & Vapes', NULL, NULL, NULL, 'LOUNGE', True, true, false, False, '', 'UAX-AUD-929831#SN295', now(), now())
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
