-- ============================================================================
-- Nature Hug — Incremental Migration: Multi-Attribute Product Variants
-- File: supabase/migrations/20261228000001_multi_attribute_variants.sql
-- ============================================================================
-- SAFE, INCREMENTAL, IDEMPOTENT, BACKWARD-COMPATIBLE
--
-- What this migration does:
--   1. Creates normalized multi-attribute tables in schema `store`:
--        - store.variant_attributes
--        - store.variant_attribute_values
--        - store.product_variant_attributes
--        - store.product_variant_attribute_values
--   2. Adds nullable/defaulted columns to existing tables (NO drops/overwrites):
--        - store.product_variants: sku, is_available, combination_key, updated_at
--        - store.order_items: variant_attributes_snapshot, sku_snapshot
--   3. Adds indexes, unique constraints, and composite FK integrity.
--   4. Seeds default reusable attributes (Scent, Size, Variant).
--   5. Maps ALL existing single-attribute product_variants into the new tables
--      (preserving every existing column, id, slug, price, stock, and order link).
--   6. Backfills order_items.variant_attributes_snapshot for historical orders.
--   7. Adds helper functions & trigger to keep combination_key synchronized.
--   8. Updates store.order_summary, admin.order_details, store.order_details,
--      and store.update_parent_product_on_variant_change() non-destructively.
--   9. Applies grants matching the project's Supabase API roles.
--
-- IMPORTANT:
--   - Take a database backup before running in production.
--   - Review column names if running against an older backup where store.products
--     uses `name_en`/`description_en` instead of `name`/`description`.
--   - This script is designed for the active schema (schema-for-new-project.sql,
--     fix-order-view.js, update-views-sort-order.js).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Helper function for safe slug normalization (idempotent)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION store.slugify_variant_text(input_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT NULLIF(
        trim(BOTH '-' FROM regexp_replace(
            lower(trim(COALESCE(input_text, ''))),
            '[^a-z0-9]+',
            '-',
            'g'
        )),
        ''
    );
$$;

-- ----------------------------------------------------------------------------
-- 1. Global reusable variant attributes (e.g., Scent, Size, Color)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store.variant_attributes (
    id          BIGSERIAL PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name_en     TEXT NOT NULL,
    name_ar     TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_active   BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT variant_attributes_slug_nonempty CHECK (length(trim(slug)) > 0),
    CONSTRAINT variant_attributes_name_en_nonempty CHECK (length(trim(name_en)) > 0)
);

-- ----------------------------------------------------------------------------
-- 2. Values belonging to each attribute (e.g., Lavender, Vanilla, 100ml)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store.variant_attribute_values (
    id            BIGSERIAL PRIMARY KEY,
    attribute_id  BIGINT NOT NULL REFERENCES store.variant_attributes(id) ON DELETE CASCADE,
    slug          TEXT NOT NULL,
    value_en      TEXT NOT NULL,
    value_ar      TEXT,
    sort_order    INTEGER NOT NULL DEFAULT 0,
    is_active     BOOLEAN NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT variant_attribute_values_slug_nonempty CHECK (length(trim(slug)) > 0),
    CONSTRAINT variant_attribute_values_value_en_nonempty CHECK (length(trim(value_en)) > 0),
    CONSTRAINT uq_variant_attr_values_attr_slug UNIQUE (attribute_id, slug),
    -- Enables composite FK from junction table guaranteeing value belongs to attribute
    CONSTRAINT uq_variant_attr_values_id_attr UNIQUE (id, attribute_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_variant_attr_values_lower_en
    ON store.variant_attribute_values (attribute_id, lower(trim(value_en)));

CREATE INDEX IF NOT EXISTS idx_variant_attr_values_attribute_id
    ON store.variant_attribute_values (attribute_id, sort_order, id);

-- ----------------------------------------------------------------------------
-- 3. Attributes assigned to each product (e.g., Product #85 uses Scent + Size)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store.product_variant_attributes (
    id            BIGSERIAL PRIMARY KEY,
    product_id    BIGINT NOT NULL REFERENCES store.products(id) ON DELETE CASCADE,
    attribute_id  BIGINT NOT NULL REFERENCES store.variant_attributes(id) ON DELETE RESTRICT,
    sort_order    INTEGER NOT NULL DEFAULT 0,
    is_required   BOOLEAN NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_product_variant_attributes UNIQUE (product_id, attribute_id)
);

CREATE INDEX IF NOT EXISTS idx_product_variant_attrs_product_id
    ON store.product_variant_attributes (product_id, sort_order, id);

CREATE INDEX IF NOT EXISTS idx_product_variant_attrs_attribute_id
    ON store.product_variant_attributes (attribute_id);

-- ----------------------------------------------------------------------------
-- 4. Attribute values assigned to each specific variant combination
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store.product_variant_attribute_values (
    id                  BIGSERIAL PRIMARY KEY,
    variant_id          BIGINT NOT NULL REFERENCES store.product_variants(id) ON DELETE CASCADE,
    attribute_id        BIGINT NOT NULL REFERENCES store.variant_attributes(id) ON DELETE RESTRICT,
    attribute_value_id  BIGINT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Each variant has at most one value per attribute
    CONSTRAINT uq_variant_attr_val_per_attr UNIQUE (variant_id, attribute_id),
    -- Composite FK guarantees attribute_value_id belongs to attribute_id
    CONSTRAINT fk_pvav_value_belongs_to_attr
        FOREIGN KEY (attribute_value_id, attribute_id)
        REFERENCES store.variant_attribute_values(id, attribute_id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_pvav_variant_id
    ON store.product_variant_attribute_values (variant_id);

CREATE INDEX IF NOT EXISTS idx_pvav_attribute_value_id
    ON store.product_variant_attribute_values (attribute_value_id);

-- ----------------------------------------------------------------------------
-- 5. Incremental columns on existing tables (zero destructive changes)
-- ----------------------------------------------------------------------------
ALTER TABLE store.product_variants
    ADD COLUMN IF NOT EXISTS sku TEXT,
    ADD COLUMN IF NOT EXISTS is_available BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS combination_key TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Ensure unique non-empty SKUs across variants
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_sku_unique
    ON store.product_variants (lower(trim(sku)))
    WHERE sku IS NOT NULL AND length(trim(sku)) > 0;

-- Ensure no two variants of the same product share the exact same attribute combination
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_combo_unique
    ON store.product_variants (product_id, combination_key)
    WHERE combination_key IS NOT NULL AND length(trim(combination_key)) > 0;

CREATE INDEX IF NOT EXISTS idx_product_variants_product_available
    ON store.product_variants (product_id, is_available, is_visible);

-- Order item snapshots so historical orders stay accurate even if attributes change later
ALTER TABLE store.order_items
    ADD COLUMN IF NOT EXISTS variant_attributes_snapshot JSONB,
    ADD COLUMN IF NOT EXISTS sku_snapshot TEXT;

CREATE INDEX IF NOT EXISTS idx_order_items_variant_id
    ON store.order_items (variant_id)
    WHERE variant_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. Function + triggers to maintain combination_key & updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION store.compute_variant_combination_key(p_variant_id BIGINT)
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
    SELECT string_agg(pvav.attribute_value_id::TEXT, '|' ORDER BY pvav.attribute_value_id ASC)
    FROM store.product_variant_attribute_values pvav
    WHERE pvav.variant_id = p_variant_id;
$$;

CREATE OR REPLACE FUNCTION store.sync_variant_combination_key_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_target_variant_id BIGINT;
    v_new_key TEXT;
BEGIN
    v_target_variant_id := COALESCE(NEW.variant_id, OLD.variant_id);
    v_new_key := store.compute_variant_combination_key(v_target_variant_id);

    UPDATE store.product_variants
    SET combination_key = v_new_key,
        updated_at = now()
    WHERE id = v_target_variant_id
      AND combination_key IS DISTINCT FROM v_new_key;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_variant_combination_key ON store.product_variant_attribute_values;
CREATE TRIGGER trg_sync_variant_combination_key
    AFTER INSERT OR UPDATE OR DELETE ON store.product_variant_attribute_values
    FOR EACH ROW
    EXECUTE FUNCTION store.sync_variant_combination_key_trigger();

CREATE OR REPLACE FUNCTION store.set_variant_attr_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_variant_attributes_updated_at ON store.variant_attributes;
CREATE TRIGGER trg_variant_attributes_updated_at
    BEFORE UPDATE ON store.variant_attributes
    FOR EACH ROW
    EXECUTE FUNCTION store.set_variant_attr_updated_at();

DROP TRIGGER IF EXISTS trg_variant_attribute_values_updated_at ON store.variant_attribute_values;
CREATE TRIGGER trg_variant_attribute_values_updated_at
    BEFORE UPDATE ON store.variant_attribute_values
    FOR EACH ROW
    EXECUTE FUNCTION store.set_variant_attr_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Seed default reusable attributes (idempotent)
-- ----------------------------------------------------------------------------
INSERT INTO store.variant_attributes (slug, name_en, name_ar, sort_order, is_active)
VALUES
    ('scent',   'Scent',   'الرائحة', 1, true),
    ('size',    'Size',    'الحجم',   2, true),
    ('variant', 'Variant', 'النوع',   3, true)
ON CONFLICT (slug) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 8. Backfill existing single-attribute variants into the new schema
--    Handles real Nature Hug data patterns safely:
--      - Size/weight labels like "50 gm", "115 gm", "100ml" -> attribute `size`
--      - Generic label "Scent" (e.g., Hand Cream 50ml)      -> derive value from variant name_en
--      - All other descriptive labels (e.g., "Crazy Love")  -> attribute `scent`
--      - Blank type_en                                      -> fallback attribute `variant` using name_en
--    NEVER modifies existing name_en/name_ar/type_en/type_ar/price/stock/slug.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_scent_attr_id   BIGINT;
    v_size_attr_id    BIGINT;
    v_variant_attr_id BIGINT;
    v_chosen_attr_id  BIGINT;
    v_val_en          TEXT;
    v_val_ar          TEXT;
    v_val_slug        TEXT;
    v_val_id          BIGINT;
    v_has_name_col    BOOLEAN;
    v_parent_name_en  TEXT;
    v_row             RECORD;
BEGIN
    SELECT id INTO v_scent_attr_id   FROM store.variant_attributes WHERE slug = 'scent';
    SELECT id INTO v_size_attr_id    FROM store.variant_attributes WHERE slug = 'size';
    SELECT id INTO v_variant_attr_id FROM store.variant_attributes WHERE slug = 'variant';

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'store'
          AND table_name   = 'products'
          AND column_name  = 'name'
    ) INTO v_has_name_col;

    -- Initialize is_available from is_visible for existing rows (only if null, defensive)
    UPDATE store.product_variants
    SET is_available = COALESCE(is_visible, true)
    WHERE is_available IS NULL;

    FOR v_row IN
        SELECT pv.id, pv.product_id, pv.name_en, pv.name_ar, pv.type_en, pv.type_ar
        FROM store.product_variants pv
        WHERE NOT EXISTS (
            SELECT 1
            FROM store.product_variant_attribute_values pvav
            WHERE pvav.variant_id = pv.id
        )
        ORDER BY pv.product_id, pv.id
    LOOP
        -- Fetch parent product name safely regardless of `name` vs `name_en` column
        IF v_has_name_col THEN
            EXECUTE 'SELECT p.name FROM store.products p WHERE p.id = $1'
                INTO v_parent_name_en USING v_row.product_id;
        ELSE
            EXECUTE 'SELECT p.name_en FROM store.products p WHERE p.id = $1'
                INTO v_parent_name_en USING v_row.product_id;
        END IF;

        -- Determine attribute and clean value label
        IF v_row.type_en IS NOT NULL AND trim(v_row.type_en) ~* '^\d+(\.\d+)?\s*(ml|gm|g|kg|l|oz)$' THEN
            -- e.g., "50 gm", "115 gm", "100ml"
            v_chosen_attr_id := v_size_attr_id;
            v_val_en := trim(v_row.type_en);
            v_val_ar := NULLIF(trim(COALESCE(v_row.type_ar, '')), '');

        ELSIF v_row.type_en IS NOT NULL AND lower(trim(v_row.type_en)) IN ('scent', 'fragrance') THEN
            -- e.g., Hand Cream 50ml where admin stored generic label "Scent" in type_en
            v_chosen_attr_id := v_scent_attr_id;
            v_val_en := trim(v_row.name_en);
            IF v_parent_name_en IS NOT NULL AND length(trim(v_parent_name_en)) > 0 THEN
                v_val_en := trim(regexp_replace(v_val_en, trim(v_parent_name_en), '', 'i'));
            END IF;
            v_val_en := trim(regexp_replace(v_val_en, '\s*\d+(\.\d+)?\s*(ml|gm|g|kg|l|oz)\s*$', '', 'i'));
            IF v_val_en IS NULL OR length(v_val_en) = 0 THEN
                v_val_en := trim(v_row.name_en);
            END IF;
            v_val_ar := NULLIF(trim(COALESCE(v_row.name_ar, '')), '');

        ELSIF v_row.type_en IS NOT NULL AND length(trim(v_row.type_en)) > 0 THEN
            -- e.g., "Crazy Love", "Mudawi", "Coconut", "Chocolate, Coffee", "Transparent"
            v_chosen_attr_id := v_scent_attr_id;
            v_val_en := trim(v_row.type_en);
            v_val_ar := NULLIF(trim(COALESCE(v_row.type_ar, '')), '');

        ELSE
            -- Fallback if type_en was empty
            v_chosen_attr_id := v_variant_attr_id;
            v_val_en := COALESCE(NULLIF(trim(v_row.name_en), ''), 'Variant ' || v_row.id::TEXT);
            v_val_ar := NULLIF(trim(COALESCE(v_row.name_ar, '')), '');
        END IF;

        v_val_slug := COALESCE(store.slugify_variant_text(v_val_en), 'val-' || v_row.id::TEXT);

        -- Upsert attribute value (case-insensitive match on value_en)
        SELECT id INTO v_val_id
        FROM store.variant_attribute_values
        WHERE attribute_id = v_chosen_attr_id
          AND (lower(trim(value_en)) = lower(trim(v_val_en)) OR slug = v_val_slug)
        LIMIT 1;

        IF v_val_id IS NULL THEN
            INSERT INTO store.variant_attribute_values (attribute_id, slug, value_en, value_ar, sort_order, is_active)
            VALUES (v_chosen_attr_id, v_val_slug, v_val_en, v_val_ar, 0, true)
            RETURNING id INTO v_val_id;
        END IF;

        -- Link attribute to product
        INSERT INTO store.product_variant_attributes (product_id, attribute_id, sort_order, is_required)
        VALUES (v_row.product_id, v_chosen_attr_id, 0, true)
        ON CONFLICT (product_id, attribute_id) DO NOTHING;

        -- Link variant combination to attribute value (trigger updates combination_key automatically)
        INSERT INTO store.product_variant_attribute_values (variant_id, attribute_id, attribute_value_id)
        VALUES (v_row.id, v_chosen_attr_id, v_val_id)
        ON CONFLICT (variant_id, attribute_id) DO NOTHING;
    END LOOP;
END;
$$;

-- Recompute combination_key for any variants that already had links before trigger creation
UPDATE store.product_variants pv
SET combination_key = store.compute_variant_combination_key(pv.id)
WHERE EXISTS (
    SELECT 1 FROM store.product_variant_attribute_values pvav WHERE pvav.variant_id = pv.id
)
AND (pv.combination_key IS NULL OR pv.combination_key <> COALESCE(store.compute_variant_combination_key(pv.id), ''));

-- ----------------------------------------------------------------------------
-- 9. Backfill historical order_items snapshots (non-destructive)
-- ----------------------------------------------------------------------------
UPDATE store.order_items oi
SET
    variant_attributes_snapshot = COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'attribute_id', va.id,
                    'attribute_slug', va.slug,
                    'attribute_name_en', va.name_en,
                    'attribute_name_ar', COALESCE(va.name_ar, va.name_en),
                    'value_id', vav.id,
                    'value_slug', vav.slug,
                    'value_en', vav.value_en,
                    'value_ar', COALESCE(vav.value_ar, vav.value_en)
                )
                ORDER BY COALESCE(pva.sort_order, va.sort_order), va.id
            )
            FROM store.product_variant_attribute_values pvav
            JOIN store.variant_attributes va ON va.id = pvav.attribute_id
            JOIN store.variant_attribute_values vav ON vav.id = pvav.attribute_value_id
            LEFT JOIN store.product_variant_attributes pva
                ON pva.product_id = oi.product_id AND pva.attribute_id = va.id
            WHERE pvav.variant_id = oi.variant_id
        ),
        '[]'::jsonb
    ),
    sku_snapshot = COALESCE(oi.sku_snapshot, (
        SELECT pv.sku FROM store.product_variants pv WHERE pv.id = oi.variant_id
    ))
WHERE oi.variant_id IS NOT NULL
  AND oi.variant_attributes_snapshot IS NULL;

-- ----------------------------------------------------------------------------
-- 10. Helper view for variant attribute details (reusable in API/queries)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW store.variant_attribute_details AS
SELECT
    pv.id AS variant_id,
    pv.product_id,
    pv.sku,
    pv.is_available,
    pv.is_visible,
    pv.combination_key,
    COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'attribute_id', va.id,
                'attribute_slug', va.slug,
                'attribute_name_en', va.name_en,
                'attribute_name_ar', COALESCE(va.name_ar, va.name_en),
                'value_id', vav.id,
                'value_slug', vav.slug,
                'value_en', vav.value_en,
                'value_ar', COALESCE(vav.value_ar, vav.value_en)
            )
            ORDER BY COALESCE(pva.sort_order, va.sort_order), va.id
        ) FILTER (WHERE va.id IS NOT NULL),
        '[]'::jsonb
    ) AS attribute_values
FROM store.product_variants pv
LEFT JOIN store.product_variant_attribute_values pvav ON pvav.variant_id = pv.id
LEFT JOIN store.variant_attributes va ON va.id = pvav.attribute_id
LEFT JOIN store.variant_attribute_values vav ON vav.id = pvav.attribute_value_id
LEFT JOIN store.product_variant_attributes pva
    ON pva.product_id = pv.product_id AND pva.attribute_id = va.id
GROUP BY pv.id;

-- ----------------------------------------------------------------------------
-- 11. Update parent product aggregation trigger to respect availability
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION store.update_parent_product_on_variant_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    parent_product_id BIGINT;
BEGIN
    IF TG_OP = 'UPDATE' AND NOT (
        OLD.stock IS DISTINCT FROM NEW.stock OR
        OLD.price IS DISTINCT FROM NEW.price OR
        OLD.is_available IS DISTINCT FROM NEW.is_available OR
        OLD.is_visible IS DISTINCT FROM NEW.is_visible
    ) THEN
        RETURN NEW;
    END IF;

    parent_product_id := COALESCE(NEW.product_id, OLD.product_id);

    -- Only recalculate if the product has at least one variant
    IF EXISTS (SELECT 1 FROM store.product_variants WHERE product_id = parent_product_id) THEN
        UPDATE store.products AS p
        SET
            stock = COALESCE((
                SELECT SUM(pv.stock)
                FROM store.product_variants AS pv
                WHERE pv.product_id = parent_product_id
                  AND COALESCE(pv.is_available, true) = true
                  AND COALESCE(pv.is_visible, true) = true
            ), 0),
            price = COALESCE((
                SELECT MIN(pv.price)
                FROM store.product_variants AS pv
                WHERE pv.product_id = parent_product_id
                  AND pv.price IS NOT NULL
                  AND COALESCE(pv.is_available, true) = true
                  AND COALESCE(pv.is_visible, true) = true
            ), p.price)
        WHERE p.id = parent_product_id;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. Update store.order_summary view (backward compatible, adds snapshot data)
--     Uses to_jsonb(p) so it works whether store.products has `name_en` or `name`.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW store.order_summary AS
SELECT
    o.customer_id,
    o.id AS order_id,
    o.created_at,
    o.status AS order_status,
    o.subtotal,
    o.discount_total,
    o.shipping_total,
    o.tax_total,
    o.grand_total,
    pc.code AS applied_promo_code,
    pc.percentage_off AS promo_percentage,
    o.payment_status,
    COALESCE(items.item_count, 0)::integer AS item_count,
    COALESCE(items.order_items, '[]'::json) AS order_items,
    o.awb
FROM store.orders o
LEFT JOIN store.promo_codes pc ON o.promo_code_id = pc.id
LEFT JOIN LATERAL (
    SELECT
        SUM(oi.quantity)::integer AS item_count,
        json_agg(
            json_build_object(
                'product_id', oi.product_id,
                'variant_id', oi.variant_id,
                'name_en', COALESCE(pv.name_en, to_jsonb(p)->>'name_en', to_jsonb(p)->>'name'),
                'name_ar', COALESCE(pv.name_ar, p.name_ar),
                'slug', COALESCE(pv.slug, p.slug),
                'image', COALESCE(pv.image, p.image_url),
                'quantity', oi.quantity,
                'price', oi.unit_price,
                'discount_per_unit', CASE WHEN COALESCE(oi.discount, 0) > 0 THEN oi.discount ELSE NULL END,
                'sku', COALESCE(oi.sku_snapshot, pv.sku),
                'variant_attributes', COALESCE(oi.variant_attributes_snapshot, vad.attribute_values, '[]'::jsonb)
            )
            ORDER BY oi.id
        ) AS order_items
    FROM store.order_items oi
    LEFT JOIN store.products p ON oi.product_id = p.id
    LEFT JOIN store.product_variants pv ON oi.variant_id = pv.id
    LEFT JOIN store.variant_attribute_details vad ON vad.variant_id = oi.variant_id
    WHERE oi.order_id = o.id
) items ON true;

-- ----------------------------------------------------------------------------
-- 13. Update admin.order_details & store.order_details (preserves ALL aliases)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS store.order_details CASCADE;
DROP VIEW IF EXISTS admin.order_details CASCADE;

CREATE OR REPLACE VIEW admin.order_details AS
SELECT
    o.id AS order_id,
    o.status AS order_status,
    o.subtotal,
    o.discount_total,
    o.grand_total AS final_order_total,
    o.shipping_total,
    o.payment_method,
    o.payment_status,
    o.note,
    o.awb,
    o.shipment_id,
    o.promo_code_id,
    o.packed,
    o.bazaar_id,
    o.applied_promo_codes,
    o.created_at AS order_date,
    o.updated_at,
    c.id AS customer_id,
    c.name AS customer_name,
    c.email AS customer_email,
    c.phone AS customer_phone,
    ca.address AS shipping_street_address,
    ca.governorate_slug,
    g.name_en AS shipping_governorate,
    g.name_ar AS shipping_governorate_ar,
    g.fees AS governorate_fees,
    COALESCE(
        (
            SELECT json_agg(
                json_build_object(
                    'id', oi.id,
                    'product_id', oi.product_id,
                    'variant_id', oi.variant_id,
                    'quantity', oi.quantity,
                    'unit_price', oi.unit_price,
                    'item_discount_per_unit', COALESCE(oi.discount, 0),
                    'line_item_total', COALESCE(oi.total, oi.unit_price * oi.quantity),
                    'item_name', COALESCE(
                        CASE
                            WHEN pv.name_en IS NOT NULL THEN COALESCE(to_jsonb(p)->>'name_en', to_jsonb(p)->>'name', '') || ' - ' || pv.name_en
                            ELSE COALESCE(to_jsonb(p)->>'name_en', to_jsonb(p)->>'name')
                        END,
                        'Unknown'
                    ),
                    'item_type', COALESCE(p.product_type, 'normal'),
                    'product_base_name', COALESCE(to_jsonb(p)->>'name_en', to_jsonb(p)->>'name', ''),
                    'variant_name', COALESCE(pv.name_en, ''),
                    'variant_type', COALESCE(pv.type_en, ''),
                    'product_slug', p.slug,
                    'product_image', p.image_url,
                    'variant_slug', pv.slug,
                    'sku', COALESCE(oi.sku_snapshot, pv.sku),
                    'variant_attributes', COALESCE(oi.variant_attributes_snapshot, vad.attribute_values, '[]'::jsonb)
                )
                ORDER BY oi.id
            )
            FROM store.order_items oi
            LEFT JOIN store.products p ON oi.product_id = p.id
            LEFT JOIN store.product_variants pv ON oi.variant_id = pv.id
            LEFT JOIN store.variant_attribute_details vad ON vad.variant_id = oi.variant_id
            WHERE oi.order_id = o.id
        ),
        '[]'::json
    ) AS items,
    COALESCE(
        (
            SELECT json_agg(opn.phone_number)
            FROM store.order_phone_numbers opn
            WHERE opn.order_id = o.id
        ),
        '[]'::json
    ) AS phone_numbers,
    pc.code AS applied_promo_code,
    pc.percentage_off AS promo_percentage,
    pc.amount_off AS promo_discount_value,
    o.created_by_customer_id,
    creator_member.name AS created_by_user_name,
    creator_member.role AS created_by_user_role
FROM store.orders o
LEFT JOIN store.customers c ON o.customer_id = c.id
LEFT JOIN store.customer_addresses ca ON o.shipping_address_id = ca.id
LEFT JOIN store.shipping_governorates g ON ca.governorate_slug = g.slug
LEFT JOIN store.promo_codes pc ON o.promo_code_id = pc.id
LEFT JOIN (
    SELECT m.user_id, m.role, cu.name
    FROM store.members m
    LEFT JOIN store.customers cu ON m.user_id = cu.id
) creator_member ON o.created_by_customer_id = creator_member.user_id
ORDER BY o.created_at DESC;

CREATE OR REPLACE VIEW store.order_details AS
SELECT * FROM admin.order_details;

-- ----------------------------------------------------------------------------
-- 14. Grants & PostgREST schema reload
-- ----------------------------------------------------------------------------
GRANT ALL ON store.variant_attributes TO anon, authenticated, service_role;
GRANT ALL ON store.variant_attribute_values TO anon, authenticated, service_role;
GRANT ALL ON store.product_variant_attributes TO anon, authenticated, service_role;
GRANT ALL ON store.product_variant_attribute_values TO anon, authenticated, service_role;

GRANT ALL ON SEQUENCE store.variant_attributes_id_seq TO anon, authenticated, service_role;
GRANT ALL ON SEQUENCE store.variant_attribute_values_id_seq TO anon, authenticated, service_role;
GRANT ALL ON SEQUENCE store.product_variant_attributes_id_seq TO anon, authenticated, service_role;
GRANT ALL ON SEQUENCE store.product_variant_attribute_values_id_seq TO anon, authenticated, service_role;

GRANT SELECT ON store.variant_attribute_details TO anon, authenticated, service_role;
GRANT SELECT ON store.order_summary TO anon, authenticated, service_role;
GRANT SELECT ON admin.order_details TO anon, authenticated, service_role;
GRANT SELECT ON store.order_details TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
