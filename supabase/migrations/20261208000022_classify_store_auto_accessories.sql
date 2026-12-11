-- Add an authoritative product department while retaining Store unit transaction/terminal compatibility.
-- Idempotent & safe in Supabase SQL Editor and Supabase CLI (allows auth.uid() IS NULL / postgres / service_role maintenance).
BEGIN;

ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS source_external_id text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_department_check;
ALTER TABLE public.inventory ADD CONSTRAINT inventory_department_check
  CHECK (department IS NULL OR (department IN ('LOUNGE', 'STORE', 'AUTO_ACCESSORIES', 'CARWASH')
    AND (department = unit OR (department = 'AUTO_ACCESSORIES' AND unit = 'STORE'))));
CREATE INDEX IF NOT EXISTS idx_inventory_department_category
  ON public.inventory (department, category, archived, name);

-- Define/refresh the department guard BEFORE backfill UPDATEs so an already-installed
-- trigger from an earlier run never blocks SQL Editor / CLI maintenance updates.
CREATE OR REPLACE FUNCTION public.protect_inventory_department_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF auth.uid() IS NULL
     OR current_setting('request.jwt.claim.role', true) = 'service_role'
     OR current_user IN ('postgres', 'service_role', 'supabase_admin')
  THEN
    IF TG_OP = 'INSERT' AND NEW.department IS NULL THEN
      IF NEW.unit IN ('LOUNGE', 'CARWASH') THEN
        NEW.department := NEW.unit;
      ELSIF NEW.unit = 'STORE' AND COALESCE(NEW.needs_review, false) = false THEN
        NEW.department := 'STORE';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.department IS NULL THEN
      IF NEW.unit IN ('LOUNGE', 'CARWASH') THEN
        NEW.department := NEW.unit;
      ELSIF NEW.unit = 'STORE' AND COALESCE(NEW.needs_review, false) = false THEN
        NEW.department := 'STORE';
      END IF;
    END IF;

    IF NEW.department IS NOT NULL AND NEW.department <> NEW.unit AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only an administrator can assign a product to another department.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.department IS DISTINCT FROM OLD.department AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an administrator can change a product department.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- Lounge and Carwash catalog rows keep their established department identity.
UPDATE public.inventory SET department = unit
WHERE department IS DISTINCT FROM unit AND unit IN ('LOUNGE', 'CARWASH');

-- Source-ID map keeps classification deterministic and safe on reruns.
CREATE TEMP TABLE ua_product_department_classification (
  source_external_id text PRIMARY KEY,
  department text,
  category text NOT NULL,
  subcategory text NOT NULL,
  needs_review boolean NOT NULL,
  review_note text NOT NULL
) ON COMMIT DROP;
INSERT INTO ua_product_department_classification VALUES
  ('trFECLOiq8ZlTcCJoNhD', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('0QflOx9VUkzGEq58kLFS', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('EWX0dEEL5hmf0oC1nUEt', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('eYvvFFxPkZYhZZ9s8HbC', 'STORE', 'Home & Personal', 'Home Fragrance', false, ''),
  ('GBpvjnsWVe4IhRzhPepF', 'STORE', 'Home & Personal', 'Home Fragrance', false, ''),
  ('yPnG7NtpHWkkkepOvtbO', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('3q3z5dG9obAMCSu9MX2R', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('Qz1IBTDR9M6IyYGuMQXo', NULL, 'Other', 'Classification review', true, 'Department is unclear from the product name and image; excluded from POS pending administrator review.'),
  ('KjnwsgWzK3SMCVgrcdmK', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('VBThKosM3A1stDIfu7jP', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('MEKpnKbH37MU1vaQkg2h', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('T8FWBPYKUrKBog3glj9f', 'AUTO_ACCESSORIES', 'Vehicle Parts', 'Replacement Parts', false, ''),
  ('9nGs06v4AdSu3v9wt3si', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('e9C7nRyhBdqGHlTjsJUI', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('H7iBxnTdQFgtBSIXF5UP', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('V20ctMnoiGAwfCkwEBfP', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('jlZ01yIWwRU8oUzFm4wu', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('gmjRDjdBaN6i5EN5aw5p', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('SXSOhd5yH58cLgBrtWf6', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('wLfjpL5LfnM6sqzurguT', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('IYcePramHgc9hRchREq7', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('QYF0AjecLJm2MteVKeSr', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('9iLAfY10TOdQJrwv2BCv', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Ab7nHdNkFvNTavh1eTmL', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('EHJU9noPwKzShq3hKwQN', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('aD3qhw0pQboNptxThkzh', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('GqvDWflOd2Ui3gv40db7', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('UEO91QXSdEyrQu1uIhzb', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('YaeNn47Xbp14cETIZKdN', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('cwutXfuEMiOSeSJrDFLG', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('ThhV8jXLw39jZ4Tyh4XO', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('jTilPeFffQqutUHQGR8A', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('LlMZCzPLfbEF0MD2NqIW', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('uW8toaC1z69zh5FHcPgf', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('NppLS5HX0OoiryWu7tZ4', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('6vgFBI9leGGu921BzUUZ', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('3Vz2KX5zBF7IJCrZ2WKh', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('r3DpkQSg4cb2jev2CuE2', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('xNML5fzqrrdRnICVQf7b', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('7UrYwBk1EUcIgBXY5Hlv', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Z8mgmjsSH5zoCTP9kzib', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('H83HwH5dQXQ6HDoVhHRe', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('FYX2O6gOxrc5t9SYi2RI', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('cExaTzbiJmAmxK4DxciB', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('XK2ftpjlk433hxyUerlF', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('IsWP7F4SpiKwcb2zx6JN', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('DfuC1ScTsNBxkxdhWzD6', 'STORE', 'Electronics', 'Audio', false, ''),
  ('tRy2tpFPH2mUavxk5gFJ', 'STORE', 'Electronics', 'Audio', false, ''),
  ('3HQ4SHE5suN7esZMrkuV', 'STORE', 'Electronics', 'Audio', false, ''),
  ('D3csxp7aSDXOC9HxvoJZ', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('g1aMXAVmhK81DvTIgSGs', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('1wHYoN43YzMn2GqP8DWM', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Rzn1E4PySc9t8via0LVu', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Z9Es8i0BVL5iUzFlvt56', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('2KfznbWa9Ah7dXjw95LR', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('xMti2kNxan7lpa6oMVHw', 'AUTO_ACCESSORIES', 'Vehicle Safety', 'Emergency & Safety', false, ''),
  ('4IztF9umQeCfAe3ILjVZ', 'AUTO_ACCESSORIES', 'Vehicle Safety', 'Emergency & Safety', false, ''),
  ('pIrnWcHb6v7Thtkl9iS2', 'AUTO_ACCESSORIES', 'Vehicle Safety', 'Emergency & Safety', false, ''),
  ('a4AV7c3S7wQvTG9OcSLl', 'AUTO_ACCESSORIES', 'Vehicle Parts', 'Replacement Parts', false, ''),
  ('R6lwKlDJy4flnTukO5Hb', 'AUTO_ACCESSORIES', 'Vehicle Parts', 'Replacement Parts', false, ''),
  ('LdAGfs7elzKq28puDZMO', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('pobmDpZpqMTYyiFjGkfy', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('rL1EAdOw5JRLdkGXCMWp', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('PA35PrD41ETW0juvE8NG', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('C2PAkMVSKVRRuERNDj1W', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Ihue6rTePLjlb9vY7wfc', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('XDgQSZEUbxYuREp1oApP', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('zth29TGoALz1BqEo19zM', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('EJlpa75CmBUhHKgHLL22', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('HxjPysV620f9erCruGjC', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('CbxVLBHBpmA7OtoO6j9F', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('pBE728f6213P3claDcdt', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('outsjo1g2MYKahH3hSwS', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('jvzscfdohmwA1rXZTuAN', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('3xoWt2DTPZk6SdHxypua', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('sVB0gCTkY5yjtOg8mnbz', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('mvMGoPU4brUXEs4Qu6Lv', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('WustjsMNdQV5j4AbvBFX', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('gfdF5Is1zsyfMpr3b6a4', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('CdO2qCLzgxK6GJoNWswZ', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('IeJ49ofMEWv5fb3ycysq', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('UyH7RbVr3M49vvLRratB', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('5yYfgN6jwyMY2GsSDSTP', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('tghNNfXJCYgcFMqLiL1U', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('eMoGZ7ugPafPqqgsGoyX', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('rd6NH0KfdYdREActceaX', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('DdQwiDvx0V5TVKN2GW1P', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('sBZO8mOw8vORdl8iOYrS', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('uE3X7FUCYGrfJzp71fz9', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('xA71PcpBlb7tl107UpWy', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('u8od5hCLArtPcSLzxAeW', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('3wiTjQcG66nco5oyal9R', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('mUydcYZ46QJs1Eyu6ebG', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('FWhcCtyKMYiihqKwgAJi', 'AUTO_ACCESSORIES', 'Vehicle Safety', 'Emergency & Safety', false, ''),
  ('fpRPesCuiyI7gM2A7LdZ', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('i2OX1AShC4OixyS325Hb', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('x5hRQ6LNU1F4us51rrvh', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('rpxiQBh5Qzk9r48Nztuk', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('EcXPchAhzXtAex4Mb9gf', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('U2Yof9UVNtNVJjcsPLNw', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('EWO52i1SpxTMEEm8yWUo', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('Ou8cCX44AAQC0N0cUk7g', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('npUJuGOFATGxTqGKeI4W', 'AUTO_ACCESSORIES', 'Vehicle Parts', 'Replacement Parts', false, ''),
  ('xoORYEkG773bxIaIJkm4', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('aFNMffWaIMpHxp3gEkI4', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('0ymFtGNih9OOft6dopzY', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('CKCCdQMoTZkvB8Wojpjd', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('iJlMygJfavVPMYGdDMww', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('VLytV8yUgeOnfUFtX8hf', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('myolQ4FYwvz6CrymN2Xu', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('XIfGlEnoMPku5fMzi2LX', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('Q2nbokQNCxjaSBHLjGh1', 'STORE', 'Electronics', 'Audio', false, ''),
  ('7WIaMNOZIXbDoNOb3RMx', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('TOjDAFZonbAEwBrJtmXE', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('gDjHQ1LZYHIvPHjOIrAj', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('oz75mTn7eVJ3WSMr4EGE', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('iQsP092zPkCMVSOgQubG', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('YAG4NWUaOnuvsQ1r2guo', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('SZ39SlAgxntUb3fsFgkn', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('0fRgLPfvnso29dwnA4H9', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('gN7yqJuaRMsOZ8WyKyYM', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('nwkre5UTtRiVXKqtzLKp', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('mNh1CZfnTCuBDFJ3KKCN', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('rDhz7fyxhzgRftV8iJu8', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('rOqNiDtVfLbyD8RmDdny', 'AUTO_ACCESSORIES', 'Car Accessories', 'Exterior Accessories', false, ''),
  ('1gDUmZZ2jZv2z8kqJAbY', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('cPVmqTyFzukenOka8uMB', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('UC7Kzcvz1ZWfWfBSlt4G', 'STORE', 'Beverages', 'Beer, Spirits & Cocktails', false, ''),
  ('9JVFYuG0hr7tAndGGbFM', NULL, 'Other', 'Classification review', true, 'Department is unclear from the product name and image; excluded from POS pending administrator review.'),
  ('u5fUTLJlCSDDPQpoLFOt', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('MRncnQT7KP36XoEvwmvt', 'STORE', 'Electronics', 'Computer Accessories', false, ''),
  ('7NACTuqgVSR4K1O6od1r', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('TNav3E9ED7m95qSdhJA3', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('CYP4FO1IWT8MHicwK4oG', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('H9F6R6yMCExSOV1mi65B', 'STORE', 'Beverages', 'Soft Drinks & Water', false, ''),
  ('SF7mCTya5wEglgFtrzEY', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('cnoQ4PxUossIipoCsqkD', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('8aFDA66Rxz4fuVUKLzl4', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('YSImzixtJC5k5iclg3h8', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('cUR8kDZz2rqusfoqYU7m', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('UAdJVkUEL9BZ9COvAqXP', 'AUTO_ACCESSORIES', 'Vehicle Parts', 'Replacement Parts', false, ''),
  ('HSl4fIVtDWV1LCGMAy4v', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('z8EwaHHTxQyXU2GxQhHi', 'STORE', 'Electronics', 'Audio', false, ''),
  ('G0XZOKFWnS2vyvHFgvCQ', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('g9U2QlRiWQ72Oq46G7DO', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('I4bUVTcemv74kpBc98ZH', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('DTe8nTYph6zUh7DJbXxT', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('8YsfNBq1HTgQ6X9iv58b', NULL, 'Other', 'Classification review', true, 'Department is unclear from the product name and image; excluded from POS pending administrator review.'),
  ('V3V154twWHotV26YzHCW', 'STORE', 'Electronics', 'Mobile Accessories', false, ''),
  ('u274kT2l2vyDDwdiGy4b', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('WOscGkgWhwFduGI921U7', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('WQ29c5gmMzRqnLKWvWE9', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('Zl2tkbYE9BCLnnE2soLQ', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('7Ktr8EohedWGKJ7SVM7Q', 'AUTO_ACCESSORIES', 'Car Care', 'Tyre & Wheel Care', false, ''),
  ('GE5ILgdvbUUwoW1kpSsI', 'AUTO_ACCESSORIES', 'Car Care', 'Cleaning, Washing & Restoration', false, ''),
  ('GTgiXbIE6KRsO0FKudPZ', 'AUTO_ACCESSORIES', 'Car Accessories', 'Interior Accessories', false, ''),
  ('Xzk8FslKTFSHPGU97PXv', 'STORE', 'Electronics', 'Audio', false, ''),
  ('iebG0inQsyN3PQv7bIDS', 'STORE', 'Electronics', 'Computer Accessories', false, '');

UPDATE public.inventory AS i SET
  department = c.department,
  category = c.category,
  subcategory = c.subcategory,
  needs_review = i.needs_review OR c.needs_review,
  review_notes = CASE WHEN c.needs_review THEN
    concat_ws('; ', NULLIF(i.review_notes, ''), c.review_note)
    ELSE i.review_notes END,
  updated_at = now()
FROM ua_product_department_classification AS c
WHERE i.unit = 'STORE'
  AND i.source_external_id = c.source_external_id
  AND i.department IS NULL
  AND COALESCE(i.review_notes, '') NOT ILIKE '%Department is unclear%'
  AND COALESCE(i.review_notes, '') NOT ILIKE '%Universal first-aid kit%'
  AND COALESCE(i.review_notes, '') NOT ILIKE '%Department classification requires%';

-- Separate car electronics and wheel hardware from body accessories; leave universal first-aid stock for review.
UPDATE public.inventory SET category = 'Car Accessories', subcategory = 'Vehicle Electronics', updated_at = now()
WHERE unit = 'STORE'
  AND source_external_id IN ('V20ctMnoiGAwfCkwEBfP', 'jlZ01yIWwRU8oUzFm4wu', 'gmjRDjdBaN6i5EN5aw5p', 'SXSOhd5yH58cLgBrtWf6')
  AND subcategory IS DISTINCT FROM 'Vehicle Electronics';

UPDATE public.inventory SET department = 'AUTO_ACCESSORIES', category = 'Vehicle Parts', subcategory = 'Wheel Hardware', updated_at = now()
WHERE unit = 'STORE'
  AND source_external_id IN ('U2Yof9UVNtNVJjcsPLNw', 'EWO52i1SpxTMEEm8yWUo')
  AND department = 'AUTO_ACCESSORIES'
  AND subcategory IS DISTINCT FROM 'Wheel Hardware';

UPDATE public.inventory SET department = NULL, category = 'Other', subcategory = 'Classification review',
  needs_review = true,
  review_notes = concat_ws('; ', NULLIF(review_notes, ''), 'Universal first-aid kit; intended business department is unclear and requires administrator review.'),
  updated_at = now()
WHERE unit = 'STORE'
  AND source_external_id = 'pIrnWcHb6v7Thtkl9iS2'
  AND department IS DISTINCT FROM 'STORE'
  AND category = 'Vehicle Safety';

-- Keep unsourced/unknown Store rows review-only instead of guessing their department.
UPDATE public.inventory
SET department = NULL,
    needs_review = true,
    review_notes = concat_ws('; ', NULLIF(review_notes, ''), 'Department classification requires administrator review.'),
    updated_at = now()
WHERE unit = 'STORE'
  AND department IS NULL
  AND COALESCE(needs_review, false) = false;

-- This omitted legacy row is independently confirmed as Store stock in the earlier inventory import.
UPDATE public.inventory SET
  department = 'STORE', category = 'Beverages', subcategory = 'Beer, Spirits & Cocktails', updated_at = now()
WHERE unit = 'STORE'
  AND lower(btrim(name)) = 'black & white 750ml'
  AND source_external_id IS NULL
  AND department IS NULL;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_department_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_department_check
  CHECK (department IS NULL OR (department IN ('LOUNGE', 'STORE', 'AUTO_ACCESSORIES', 'CARWASH')
    AND ((type = 'STORE' AND department IN ('STORE', 'AUTO_ACCESSORIES')) OR type = department)));
ALTER TABLE public.user_held_bills ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.user_held_bills DROP CONSTRAINT IF EXISTS user_held_bills_department_check;
ALTER TABLE public.user_held_bills ADD CONSTRAINT user_held_bills_department_check
  CHECK (department IS NULL OR (department IN ('LOUNGE', 'STORE', 'AUTO_ACCESSORIES', 'CARWASH')
    AND ((type = 'STORE' AND department IN ('STORE', 'AUTO_ACCESSORIES')) OR type = department)));

-- Department reassignment is restricted to active administrators.
DROP TRIGGER IF EXISTS trg_protect_inventory_department_changes ON public.inventory;
CREATE TRIGGER trg_protect_inventory_department_changes
  BEFORE INSERT OR UPDATE OF department ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.protect_inventory_department_changes();

CREATE OR REPLACE FUNCTION public.validate_order_product_department()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  item jsonb;
  product_id text;
  item_department text;
  product_unit text;
  product_department text;
BEGIN
  IF NEW.type NOT IN ('LOUNGE', 'STORE') THEN RETURN NEW; END IF;
  IF NEW.department IS NULL THEN
    IF TG_OP = 'INSERT'
       OR NEW.items IS DISTINCT FROM OLD.items
       OR NEW.type IS DISTINCT FROM OLD.type
    THEN
      RAISE EXCEPTION 'New Lounge and Store orders must identify the product department.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF jsonb_typeof(COALESCE(NEW.items, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Order items must be a JSON array.'
      USING ERRCODE = '22023';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) AS value LOOP
    IF TG_OP = 'INSERT' OR NEW.items IS DISTINCT FROM OLD.items THEN
      item_department := NULLIF(btrim(COALESCE(item ->> 'department', '')), '');
      IF item_department IS NULL THEN
        RAISE EXCEPTION 'New Lounge and Store orders must identify the product department for every item.'
          USING ERRCODE = '22023';
      END IF;
      IF item_department IS DISTINCT FROM NEW.department THEN
        RAISE EXCEPTION 'Order item department does not match the selected product department.'
          USING ERRCODE = '22023';
      END IF;
    END IF;
    product_id := NULLIF(btrim(COALESCE(item ->> 'productId', '')), '');
    IF product_id IS NULL THEN CONTINUE; END IF;
    SELECT unit, department INTO product_unit, product_department
      FROM public.inventory WHERE id = product_id;
    IF NOT FOUND OR product_unit <> NEW.type OR product_department IS DISTINCT FROM NEW.department THEN
      RAISE EXCEPTION 'Order item does not belong to the selected product department.'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_validate_order_product_department ON public.orders;
CREATE TRIGGER trg_validate_order_product_department
  BEFORE INSERT OR UPDATE OF items, department, type ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.validate_order_product_department();
DROP TRIGGER IF EXISTS trg_validate_held_bill_product_department ON public.user_held_bills;
CREATE TRIGGER trg_validate_held_bill_product_department
  BEFORE INSERT OR UPDATE OF items, department, type ON public.user_held_bills
  FOR EACH ROW EXECUTE FUNCTION public.validate_order_product_department();

COMMIT;
