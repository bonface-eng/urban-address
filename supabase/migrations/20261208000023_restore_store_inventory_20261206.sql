-- The 2026-12-06 stocktake identifies all 158 source rows as unit STORE.
-- This migration installs a narrowly scoped, administrator-authenticated RPC for
-- restoring the 119 rows previously moved to Auto Accessories or review-only.
-- It changes only department, obsolete department-ambiguity notes, and updated_at.
-- The function inserts/deletes/merges no records and never changes stock or sales.

CREATE OR REPLACE FUNCTION public.restore_store_inventory_20261206()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $restore$
DECLARE
  source_ids text[] := ARRAY[
  'trFECLOiq8ZlTcCJoNhD',
  '0QflOx9VUkzGEq58kLFS',
  'EWX0dEEL5hmf0oC1nUEt',
  '3q3z5dG9obAMCSu9MX2R',
  'Qz1IBTDR9M6IyYGuMQXo',
  'KjnwsgWzK3SMCVgrcdmK',
  'VBThKosM3A1stDIfu7jP',
  'MEKpnKbH37MU1vaQkg2h',
  'T8FWBPYKUrKBog3glj9f',
  '9nGs06v4AdSu3v9wt3si',
  'e9C7nRyhBdqGHlTjsJUI',
  'H7iBxnTdQFgtBSIXF5UP',
  'V20ctMnoiGAwfCkwEBfP',
  'jlZ01yIWwRU8oUzFm4wu',
  'gmjRDjdBaN6i5EN5aw5p',
  'SXSOhd5yH58cLgBrtWf6',
  'wLfjpL5LfnM6sqzurguT',
  'IYcePramHgc9hRchREq7',
  'QYF0AjecLJm2MteVKeSr',
  '9iLAfY10TOdQJrwv2BCv',
  'Ab7nHdNkFvNTavh1eTmL',
  'GqvDWflOd2Ui3gv40db7',
  'UEO91QXSdEyrQu1uIhzb',
  'ThhV8jXLw39jZ4Tyh4XO',
  'jTilPeFffQqutUHQGR8A',
  'LlMZCzPLfbEF0MD2NqIW',
  'uW8toaC1z69zh5FHcPgf',
  'NppLS5HX0OoiryWu7tZ4',
  '7UrYwBk1EUcIgBXY5Hlv',
  'Z8mgmjsSH5zoCTP9kzib',
  'H83HwH5dQXQ6HDoVhHRe',
  'FYX2O6gOxrc5t9SYi2RI',
  'cExaTzbiJmAmxK4DxciB',
  'XK2ftpjlk433hxyUerlF',
  'IsWP7F4SpiKwcb2zx6JN',
  'D3csxp7aSDXOC9HxvoJZ',
  'g1aMXAVmhK81DvTIgSGs',
  '1wHYoN43YzMn2GqP8DWM',
  'Rzn1E4PySc9t8via0LVu',
  'xMti2kNxan7lpa6oMVHw',
  '4IztF9umQeCfAe3ILjVZ',
  'pIrnWcHb6v7Thtkl9iS2',
  'a4AV7c3S7wQvTG9OcSLl',
  'R6lwKlDJy4flnTukO5Hb',
  'LdAGfs7elzKq28puDZMO',
  'pobmDpZpqMTYyiFjGkfy',
  'rL1EAdOw5JRLdkGXCMWp',
  'PA35PrD41ETW0juvE8NG',
  'C2PAkMVSKVRRuERNDj1W',
  'Ihue6rTePLjlb9vY7wfc',
  'XDgQSZEUbxYuREp1oApP',
  'zth29TGoALz1BqEo19zM',
  'EJlpa75CmBUhHKgHLL22',
  'HxjPysV620f9erCruGjC',
  'CbxVLBHBpmA7OtoO6j9F',
  'pBE728f6213P3claDcdt',
  'outsjo1g2MYKahH3hSwS',
  'jvzscfdohmwA1rXZTuAN',
  '3xoWt2DTPZk6SdHxypua',
  'sVB0gCTkY5yjtOg8mnbz',
  'mvMGoPU4brUXEs4Qu6Lv',
  'WustjsMNdQV5j4AbvBFX',
  'gfdF5Is1zsyfMpr3b6a4',
  'CdO2qCLzgxK6GJoNWswZ',
  'IeJ49ofMEWv5fb3ycysq',
  'UyH7RbVr3M49vvLRratB',
  '5yYfgN6jwyMY2GsSDSTP',
  'tghNNfXJCYgcFMqLiL1U',
  'eMoGZ7ugPafPqqgsGoyX',
  'rd6NH0KfdYdREActceaX',
  'DdQwiDvx0V5TVKN2GW1P',
  'sBZO8mOw8vORdl8iOYrS',
  'uE3X7FUCYGrfJzp71fz9',
  'xA71PcpBlb7tl107UpWy',
  'u8od5hCLArtPcSLzxAeW',
  'mUydcYZ46QJs1Eyu6ebG',
  'FWhcCtyKMYiihqKwgAJi',
  'i2OX1AShC4OixyS325Hb',
  'x5hRQ6LNU1F4us51rrvh',
  'rpxiQBh5Qzk9r48Nztuk',
  'EcXPchAhzXtAex4Mb9gf',
  'U2Yof9UVNtNVJjcsPLNw',
  'EWO52i1SpxTMEEm8yWUo',
  'npUJuGOFATGxTqGKeI4W',
  'xoORYEkG773bxIaIJkm4',
  'CKCCdQMoTZkvB8Wojpjd',
  'iJlMygJfavVPMYGdDMww',
  '7WIaMNOZIXbDoNOb3RMx',
  'TOjDAFZonbAEwBrJtmXE',
  'gDjHQ1LZYHIvPHjOIrAj',
  'oz75mTn7eVJ3WSMr4EGE',
  'iQsP092zPkCMVSOgQubG',
  'YAG4NWUaOnuvsQ1r2guo',
  'gN7yqJuaRMsOZ8WyKyYM',
  'rOqNiDtVfLbyD8RmDdny',
  '1gDUmZZ2jZv2z8kqJAbY',
  'cPVmqTyFzukenOka8uMB',
  '9JVFYuG0hr7tAndGGbFM',
  'u5fUTLJlCSDDPQpoLFOt',
  '7NACTuqgVSR4K1O6od1r',
  'TNav3E9ED7m95qSdhJA3',
  'SF7mCTya5wEglgFtrzEY',
  'cnoQ4PxUossIipoCsqkD',
  '8aFDA66Rxz4fuVUKLzl4',
  'YSImzixtJC5k5iclg3h8',
  'cUR8kDZz2rqusfoqYU7m',
  'UAdJVkUEL9BZ9COvAqXP',
  'HSl4fIVtDWV1LCGMAy4v',
  'G0XZOKFWnS2vyvHFgvCQ',
  'g9U2QlRiWQ72Oq46G7DO',
  'I4bUVTcemv74kpBc98ZH',
  '8YsfNBq1HTgQ6X9iv58b',
  'u274kT2l2vyDDwdiGy4b',
  'WOscGkgWhwFduGI921U7',
  'WQ29c5gmMzRqnLKWvWE9',
  'Zl2tkbYE9BCLnnE2soLQ',
  '7Ktr8EohedWGKJ7SVM7Q',
  'GE5ILgdvbUUwoW1kpSsI',
  'GTgiXbIE6KRsO0FKudPZ'
]::text[];
  matched_rows integer;
  duplicate_ids integer;
  restored_rows integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'An authenticated administrator is required to restore Store inventory.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO matched_rows
  FROM public.inventory
  WHERE unit = 'STORE' AND source_external_id = ANY(source_ids);

  SELECT count(*) INTO duplicate_ids
  FROM (
    SELECT source_external_id
    FROM public.inventory
    WHERE unit = 'STORE' AND source_external_id = ANY(source_ids)
    GROUP BY source_external_id
    HAVING count(*) > 1
  ) duplicate_source_rows;

  IF matched_rows <> 119 OR duplicate_ids <> 0 THEN
    RAISE EXCEPTION 'Store recovery stopped safely: expected 119 unique imported records, found % rows and % duplicate source IDs.', matched_rows, duplicate_ids;
  END IF;

  UPDATE public.inventory AS i
  SET department = 'STORE',
      review_notes = NULLIF(
        btrim(
          regexp_replace(
            regexp_replace(
              COALESCE(i.review_notes, ''),
              '(^|;[ ]*)Department is unclear from the product name and image; excluded from POS pending administrator review[.]?',
              '', 'gi'
            ),
            '(^|;[ ]*)Universal first-aid kit; intended business department is unclear and requires administrator review[.]?',
            '', 'gi'
          ),
          '; '
        ),
        ''
      ),
      updated_at = now()
  WHERE i.unit = 'STORE'
    AND i.source_external_id = ANY(source_ids)
    AND (i.department IS DISTINCT FROM 'STORE'
         OR i.review_notes ILIKE '%Department is unclear from the product name and image%'
         OR i.review_notes ILIKE '%Universal first-aid kit; intended business department is unclear%');

  GET DIAGNOSTICS restored_rows = ROW_COUNT;
  RETURN restored_rows;
END
$restore$;

REVOKE ALL ON FUNCTION public.restore_store_inventory_20261206() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.restore_store_inventory_20261206() FROM anon;
GRANT EXECUTE ON FUNCTION public.restore_store_inventory_20261206() TO authenticated;
COMMENT ON FUNCTION public.restore_store_inventory_20261206() IS
  'Admin-authenticated, idempotent recovery of the 119 Store stocktake rows identified in Inventory_STORE_2026-12-06.';
