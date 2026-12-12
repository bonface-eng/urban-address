
BEGIN;

-- ============================================================
-- URBAN AUTO EXPRESS
-- HISTORICAL ATTENDANT COMMISSION RESTORATION
--
-- Purpose:
-- 1. Find paid CARWASH orders.
-- 2. Verify the assigned attendant.
-- 3. Resolve commission rates per order line.
-- 4. Insert missing commission ledger entries.
-- 5. Prevent duplicate restoration entries.
--
-- SAFETY:
-- - Does not delete existing records.
-- - Does not overwrite existing ledger entries.
-- - Does not reset commission reversal fields.
-- - Does not modify historical job records.
-- - Skips records whose attendant or commission rate
--   cannot be verified.
-- ============================================================

DO $$
DECLARE
    v_order RECORD;
    v_item RECORD;

    v_total_orders INTEGER := 0;
    v_orders_with_attendant INTEGER := 0;
    v_inserted_entries INTEGER := 0;
    v_skipped_no_attendant INTEGER := 0;
    v_skipped_invalid_attendant INTEGER := 0;
    v_skipped_no_rate INTEGER := 0;
    v_skipped_invalid_items INTEGER := 0;
    v_existing_entries INTEGER := 0;

    v_total_commission NUMERIC := 0;

    v_order_id TEXT;
    v_attendant_id TEXT;
    v_attendant_name TEXT;
    v_order_total NUMERIC;
    v_subtotal NUMERIC;
    v_eligible_total NUMERIC;

    v_product_id TEXT;
    v_service_name TEXT;
    v_line_price NUMERIC;
    v_line_quantity NUMERIC;
    v_line_amount NUMERIC;
    v_commission_base NUMERIC;
    v_service_rate NUMERIC;
    v_commission_amount NUMERIC;

    v_items JSONB;
    v_line_index INTEGER;
    v_rows_inserted INTEGER;

    v_attendant_exists BOOLEAN;
    v_rate_found BOOLEAN;

    v_profile_id_column TEXT;
    v_audit_available BOOLEAN := FALSE;

    v_duplicate_count BIGINT;

BEGIN

    -- ========================================================
    -- 1. VERIFY REQUIRED TABLES
    -- ========================================================

    IF to_regclass('public.orders') IS NULL THEN
        RAISE EXCEPTION
            'Required table public.orders does not exist.';
    END IF;

    IF to_regclass('public.profiles') IS NULL THEN
        RAISE EXCEPTION
            'Required table public.profiles does not exist.';
    END IF;

    IF to_regclass('public.carwash_commission_ledger') IS NULL THEN
        RAISE EXCEPTION
            'public.carwash_commission_ledger does not exist. Create and verify the ledger table before running this migration.';
    END IF;

    -- ========================================================
    -- 2. VERIFY REQUIRED LEDGER COLUMNS
    -- ========================================================

    IF EXISTS (
        SELECT required.column_name
        FROM (
            VALUES
                ('ticket_id'),
                ('line_item_id'),
                ('line_index'),
                ('product_id'),
                ('service_name'),
                ('attendant_id'),
                ('attendant_name'),
                ('base_amount'),
                ('rate'),
                ('commission_amount'),
                ('entry_type'),
                ('event_key'),
                ('status')
        ) AS required(column_name)
        WHERE NOT EXISTS (
            SELECT 1
            FROM information_schema.columns c
            WHERE c.table_schema = 'public'
              AND c.table_name = 'carwash_commission_ledger'
              AND c.column_name = required.column_name
        )
    ) THEN
        RAISE EXCEPTION
            'Commission ledger is missing one or more required columns. Inspect its schema before proceeding.';
    END IF;

    -- ========================================================
    -- 3. VERIFY PROFILE IDENTIFIER
    -- ========================================================

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'id'
    ) THEN
        v_profile_id_column := 'id';

    ELSIF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'uid'
    ) THEN
        v_profile_id_column := 'uid';

    ELSE
        RAISE EXCEPTION
            'No id or uid column exists in public.profiles. Cannot verify attendants safely.';
    END IF;

    -- ========================================================
    -- 4. CHECK EXISTING DUPLICATE LEDGER KEYS
    -- ========================================================

    EXECUTE '
        SELECT COUNT(*)
        FROM (
            SELECT
                ticket_id,
                line_item_id,
                attendant_id,
                entry_type,
                event_key
            FROM public.carwash_commission_ledger
            GROUP BY
                ticket_id,
                line_item_id,
                attendant_id,
                entry_type,
                event_key
            HAVING COUNT(*) > 1
        ) duplicates
    '
    INTO v_duplicate_count;

    IF v_duplicate_count > 0 THEN
        RAISE EXCEPTION
            'Existing duplicate commission ledger keys detected (% groups). No restoration was performed. Review duplicates before proceeding.',
            v_duplicate_count;
    END IF;

    -- Unique index guarantees idempotency for this natural key.
    CREATE UNIQUE INDEX IF NOT EXISTS
        uq_carwash_commission_restoration_key
    ON public.carwash_commission_ledger (
        ticket_id,
        line_item_id,
        attendant_id,
        entry_type,
        event_key
    );

    -- ========================================================
    -- 5. VERIFY SOURCE ORDER COLUMNS
    --
    -- JSON extraction avoids hard-coded mixed-case column
    -- references and allows optional fields to be absent.
    -- ========================================================

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'id'
    ) THEN
        RAISE EXCEPTION
            'orders.id does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'type'
    ) THEN
        RAISE EXCEPTION
            'orders.type does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'total'
    ) THEN
        RAISE EXCEPTION
            'orders.total does not exist.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'attendant_id'
    ) THEN
        RAISE EXCEPTION
            'orders.attendant_id does not exist. Cannot safely associate historical commissions.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'orders'
          AND column_name = 'items'
    ) THEN
        RAISE EXCEPTION
            'orders.items does not exist.';
    END IF;

    -- ========================================================
    -- 6. PROCESS PAID CARWASH ORDERS
    -- ========================================================

    FOR v_order IN
        SELECT to_jsonb(o) AS order_data
        FROM public.orders o
        WHERE UPPER(COALESCE(to_jsonb(o)->>'type', '')) = 'CARWASH'
          AND (
              UPPER(COALESCE(to_jsonb(o)->>'status', '')) = 'PAID'
              OR
              UPPER(COALESCE(to_jsonb(o)->>'payment_status', '')) = 'PAID'
          )
          AND to_jsonb(o)->>'id' IS NOT NULL
        ORDER BY to_jsonb(o)->>'id'
    LOOP

        v_total_orders := v_total_orders + 1;

        v_order_id := v_order.order_data->>'id';

        v_attendant_id :=
            NULLIF(BTRIM(v_order.order_data->>'attendant_id'), '');

        v_attendant_name :=
            COALESCE(
                NULLIF(BTRIM(v_order.order_data->>'attendant_name'), ''),
                'Unknown attendant'
            );

        -- -----------------------------------------------
        -- 6A. Verify attendant assignment
        -- -----------------------------------------------

        IF v_attendant_id IS NULL THEN
            v_skipped_no_attendant :=
                v_skipped_no_attendant + 1;
            CONTINUE;
        END IF;

        EXECUTE FORMAT(
            'SELECT EXISTS (
                SELECT 1
                FROM public.profiles p
                WHERE p.%I::TEXT = $1
                  AND UPPER(COALESCE(to_jsonb(p)->>''role'', '''')) = ''ATTENDANT''
            )',
            v_profile_id_column
        )
        INTO v_attendant_exists
        USING v_attendant_id;

        IF NOT v_attendant_exists THEN
            v_skipped_invalid_attendant :=
                v_skipped_invalid_attendant + 1;
            CONTINUE;
        END IF;

        v_orders_with_attendant :=
            v_orders_with_attendant + 1;

        -- -----------------------------------------------
        -- 6B. Read order items
        -- -----------------------------------------------

        v_items := v_order.order_data->'items';

        IF v_items IS NULL
           OR jsonb_typeof(v_items) <> 'array'
           OR jsonb_array_length(v_items) = 0 THEN

            v_skipped_invalid_items :=
                v_skipped_invalid_items + 1;
            CONTINUE;
        END IF;

        -- -----------------------------------------------
        -- 6C. Calculate original item subtotal
        -- -----------------------------------------------

        v_subtotal := 0;

        FOR v_item IN
            SELECT
                value AS item_data,
                ordinality::INTEGER AS item_position
            FROM jsonb_array_elements(v_items)
                 WITH ORDINALITY
        LOOP

            IF COALESCE(v_item.item_data->>'price', '') !~ '^[0-9]+(\.[0-9]+)?$'
               OR (
                   v_item.item_data ? 'quantity'
                   AND COALESCE(v_item.item_data->>'quantity', '') !~ '^[0-9]+(\.[0-9]+)?$'
               ) THEN

                v_skipped_invalid_items :=
                    v_skipped_invalid_items + 1;

                v_subtotal := NULL;
                EXIT;
            END IF;

            v_line_price :=
                GREATEST(
                    COALESCE((v_item.item_data->>'price')::NUMERIC, 0),
                    0
                );

            v_line_quantity :=
                GREATEST(
                    COALESCE((v_item.item_data->>'quantity')::NUMERIC, 1),
                    0
                );

            v_subtotal :=
                v_subtotal + (v_line_price * v_line_quantity);

        END LOOP;

        IF v_subtotal IS NULL OR v_subtotal <= 0 THEN
            v_skipped_invalid_items :=
                v_skipped_invalid_items + 1;
            CONTINUE;
        END IF;

        -- -----------------------------------------------
        -- 6D. Verify order total
        -- -----------------------------------------------

        IF COALESCE(v_order.order_data->>'total', '') !~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_skipped_invalid_items :=
                v_skipped_invalid_items + 1;
            CONTINUE;
        END IF;

        v_order_total :=
            GREATEST(
                COALESCE(
                    (v_order.order_data->>'total')::NUMERIC,
                    0
                ),
                0
            );

        -- Cap eligible commission base at item subtotal.
        -- This corrects the original LEAST(total, 0) bug.
        v_eligible_total :=
            LEAST(v_order_total, v_subtotal);

        IF v_eligible_total <= 0 THEN
            v_skipped_invalid_items :=
                v_skipped_invalid_items + 1;
            CONTINUE;
        END IF;

        -- ====================================================
        -- 7. PROCESS EACH SERVICE LINE INDEPENDENTLY
        -- ====================================================

        FOR v_item IN
            SELECT
                value AS item_data,
                ordinality::INTEGER AS item_position
            FROM jsonb_array_elements(v_items)
                 WITH ORDINALITY
        LOOP

            v_line_index := v_item.item_position - 1;

            v_product_id :=
                NULLIF(v_item.item_data->>'productId', '');

            v_service_name :=
                COALESCE(
                    NULLIF(v_item.item_data->>'name', ''),
                    'Car Wash service'
                );

            v_line_price :=
                GREATEST(
                    COALESCE(
                        (v_item.item_data->>'price')::NUMERIC,
                        0
                    ),
                    0
                );

            v_line_quantity :=
                GREATEST(
                    COALESCE(
                        (v_item.item_data->>'quantity')::NUMERIC,
                        1
                    ),
                    0
                );

            v_line_amount :=
                v_line_price * v_line_quantity;

            IF v_line_amount <= 0 THEN
                v_skipped_invalid_items :=
                    v_skipped_invalid_items + 1;
                CONTINUE;
            END IF;

            -- -------------------------------------------
            -- 7A. Resolve commission rate for THIS item
            -- -------------------------------------------

            v_service_rate := NULL;
            v_rate_found := FALSE;

            -- First choice: matching active carwash service.
            IF to_regclass('public.carwash_services') IS NOT NULL
               AND v_product_id IS NOT NULL THEN

                EXECUTE '
                    SELECT NULLIF(to_jsonb(s)->>''commission'', '''')::NUMERIC
                    FROM public.carwash_services s
                    WHERE to_jsonb(s)->>''id'' = $1
                      AND COALESCE(
                          (to_jsonb(s)->>''is_active'')::BOOLEAN,
                          TRUE
                      ) = TRUE
                    LIMIT 1
                '
                INTO v_service_rate
                USING v_product_id;

                IF v_service_rate IS NOT NULL THEN
                    v_rate_found := TRUE;
                END IF;

            END IF;

            -- Second choice: inventory fallback.
            IF NOT v_rate_found
               AND to_regclass('public.inventory') IS NOT NULL THEN

                EXECUTE '
                    SELECT NULLIF(to_jsonb(i)->>''commission'', '''')::NUMERIC
                    FROM public.inventory i
                    WHERE UPPER(COALESCE(to_jsonb(i)->>''unit'', '''')) = ''CARWASH''
                      AND COALESCE(
                          (to_jsonb(i)->>''archived'')::BOOLEAN,
                          FALSE
                      ) = FALSE
                    LIMIT 1
                '
                INTO v_service_rate;

                IF v_service_rate IS NOT NULL THEN
                    v_rate_found := TRUE;
                END IF;

            END IF;

            -- Never invent a commission rate.
            IF NOT v_rate_found
               OR v_service_rate IS NULL
               OR v_service_rate < 0
               OR v_service_rate > 100 THEN

                v_skipped_no_rate :=
                    v_skipped_no_rate + 1;

                CONTINUE;
            END IF;

            -- -------------------------------------------
            -- 7B. Calculate allocated commission base
            -- -------------------------------------------

            v_commission_base :=
                ROUND(
                    v_line_amount * v_eligible_total / v_subtotal,
                    2
                );

            v_commission_amount :=
                ROUND(
                    v_commission_base * v_service_rate / 100,
                    2
                );

            -- -------------------------------------------
            -- 7C. Insert only missing ledger entries
            -- -------------------------------------------

            INSERT INTO public.carwash_commission_ledger (
                ticket_id,
                line_item_id,
                line_index,
                product_id,
                service_name,
                attendant_id,
                attendant_name,
                base_amount,
                rate,
                commission_amount,
                entry_type,
                event_key,
                status
            )
            VALUES (
                v_order_id,
                v_order_id || ':' || v_line_index::TEXT,
                v_line_index,
                v_product_id,
                v_service_name,
                v_attendant_id,
                v_attendant_name,
                v_commission_base,
                v_service_rate,
                v_commission_amount,
                'EARNED',
                'original',
                'POSTED'
            )
            ON CONFLICT DO NOTHING;

            GET DIAGNOSTICS v_rows_inserted = ROW_COUNT;

            IF v_rows_inserted > 0 THEN

                v_inserted_entries :=
                    v_inserted_entries + 1;

                v_total_commission :=
                    v_total_commission + v_commission_amount;

            ELSE

                v_existing_entries :=
                    v_existing_entries + 1;

            END IF;

        END LOOP;

    END LOOP;

    -- ========================================================
    -- 8. OPTIONAL RECOVERY AUDIT
    -- ========================================================

    IF to_regclass('public.recovery_audit') IS NOT NULL
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'source_table'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'record_count'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'snapshot_json'
       )
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'recovery_audit'
             AND column_name = 'notes'
       )
    THEN

        v_audit_available := TRUE;

        INSERT INTO public.recovery_audit (
            source_table,
            record_count,
            snapshot_json,
            notes
        )
        VALUES (
            'attendant_commission_restoration',
            v_inserted_entries,
            jsonb_build_object(
                'orders_examined', v_total_orders,
                'orders_with_verified_attendants', v_orders_with_attendant,
                'commission_entries_inserted', v_inserted_entries,
                'existing_entries_skipped', v_existing_entries,
                'skipped_no_attendant', v_skipped_no_attendant,
                'skipped_invalid_attendant', v_skipped_invalid_attendant,
                'skipped_no_verified_rate', v_skipped_no_rate,
                'skipped_invalid_items', v_skipped_invalid_items,
                'inserted_commission_total_kes', v_total_commission,
                'restoration_timestamp', NOW()
            ),
            'Historical attendant commission restoration. Existing records preserved.'
        );

    END IF;

    -- ========================================================
    -- 9. FINAL EXECUTION REPORT
    -- ========================================================

    RAISE NOTICE '================================================';
    RAISE NOTICE 'ATTENDANT COMMISSION RESTORATION REPORT';
    RAISE NOTICE '================================================';
    RAISE NOTICE 'Paid carwash orders examined: %', v_total_orders;
    RAISE NOTICE 'Orders with verified attendants: %', v_orders_with_attendant;
    RAISE NOTICE 'New commission entries inserted: %', v_inserted_entries;
    RAISE NOTICE 'Existing entries skipped: %', v_existing_entries;
    RAISE NOTICE 'Skipped: no attendant: %', v_skipped_no_attendant;
    RAISE NOTICE 'Skipped: invalid attendant: %', v_skipped_invalid_attendant;
    RAISE NOTICE 'Skipped: missing/invalid commission rate: %', v_skipped_no_rate;
    RAISE NOTICE 'Skipped: invalid items or totals: %', v_skipped_invalid_items;
    RAISE NOTICE 'New commission amount: KES %', v_total_commission;
    RAISE NOTICE 'Recovery audit available: %', v_audit_available;
    RAISE NOTICE '================================================';

END;
$$;

COMMIT;

-- ============================================================
-- 10. VERIFY RESTORED COMMISSION LEDGER
-- ============================================================

SELECT
    attendant_id,
    attendant_name,
    COUNT(*) AS commission_entries,
    COUNT(DISTINCT ticket_id) AS distinct_orders,
    SUM(base_amount) AS total_commission_base_kes,
    SUM(commission_amount) AS total_commission_kes
FROM public.carwash_commission_ledger
WHERE entry_type = 'EARNED'
  AND status = 'POSTED'
GROUP BY attendant_id, attendant_name
ORDER BY total_commission_kes DESC;

-- ============================================================
-- 11. VERIFY RECENT RESTORATION ENTRIES
-- ============================================================

SELECT
    ticket_id,
    line_item_id,
    attendant_id,
    attendant_name,
    service_name,
    base_amount,
    rate,
    commission_amount,
    status,
    event_key
FROM public.carwash_commission_ledger
WHERE entry_type = 'EARNED'
  AND event_key = 'original'
ORDER BY ticket_id, line_index
LIMIT 100;

-- ============================================================
-- END
-- ============================================================
