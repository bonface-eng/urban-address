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
  -- Skip an item already imported from the inventory PDF under the same identity.
  SELECT 1 FROM public.inventory e
  WHERE e.unit = v.unit::text
    AND lower(e.name) = lower(v.name::text)
    AND e.archived = false
    AND e.source_ref LIKE 'INVENTORY-PDF:%'
)
-- source_ref has its own unique index; the name-based ON CONFLICT target below
-- cannot handle a collision on that separate constraint. Skip an already-used
-- audit reference so rerunning this import remains safe and non-destructive.