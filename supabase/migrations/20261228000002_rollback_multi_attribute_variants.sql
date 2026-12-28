-- ============================================================================
-- Nature Hug — Rollback Migration: Multi-Attribute Product Variants
-- File: supabase/migrations/20261228000002_rollback_multi_attribute_variants.sql
-- ============================================================================
-- WARNING:
--   - This script removes the multi-attribute variant tables and columns added
--     by 20261228000001_multi_attribute_variants.sql.
--   - All original products, single-attribute product_variants columns,
--     orders, and order_items rows remain completely intact.
--   - Back up any custom attribute/SKU data before rolling back.
-- ============================================================================

BEGIN;

-- 1. Restore store.order_summary without snapshot/variant_attributes columns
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
                'name_en', COALESCE(pv.name_en, to_jsonb(p)->>'name_en', to_jsonb(p)->>'name'),
                'name_ar', COALESCE(pv.name_ar, p.name_ar),
                'slug', COALESCE(pv.slug, p.slug),
                'image', COALESCE(pv.image, p.image_url),
                'quantity', oi.quantity,
                'price', oi.unit_price
            )
            ORDER BY oi.id
        ) AS order_items
    FROM store.order_items oi
    LEFT JOIN store.products p ON oi.product_id = p.id
    LEFT JOIN store.product_variants pv ON oi.variant_id = pv.id
    WHERE oi.order_id = o.id
) items ON true;

-- 2. Restore admin.order_details & store.order_details to prior definition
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
                    'variant_slug', pv.slug
                )
            )
            FROM store.order_items oi
            LEFT JOIN store.products p ON oi.product_id = p.id
            LEFT JOIN store.product_variants pv ON oi.variant_id = pv.id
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

GRANT SELECT ON store.order_summary TO anon, authenticated, service_role;
GRANT SELECT ON admin.order_details TO anon, authenticated, service_role;
GRANT SELECT ON store.order_details TO anon, authenticated, service_role;

-- 3. Restore original parent product aggregation trigger function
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
        OLD.price IS DISTINCT FROM NEW.price
    ) THEN
        RETURN NEW;
    END IF;

    parent_product_id := COALESCE(NEW.product_id, OLD.product_id);

    UPDATE store.products AS p
    SET
        stock = (
            SELECT COALESCE(SUM(pv.stock), 0)
            FROM store.product_variants AS pv
            WHERE pv.product_id = parent_product_id
        ),
        price = (
            SELECT MIN(pv.price)
            FROM store.product_variants AS pv
            WHERE pv.product_id = parent_product_id AND pv.price IS NOT NULL
        )
    WHERE p.id = parent_product_id;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

-- 4. Drop helper view
DROP VIEW IF EXISTS store.variant_attribute_details CASCADE;

-- 5. Drop triggers and functions
DROP TRIGGER IF EXISTS trg_sync_variant_combination_key ON store.product_variant_attribute_values;
DROP TRIGGER IF EXISTS trg_variant_attributes_updated_at ON store.variant_attributes;
DROP TRIGGER IF EXISTS trg_variant_attribute_values_updated_at ON store.variant_attribute_values;

DROP FUNCTION IF EXISTS store.sync_variant_combination_key_trigger();
DROP FUNCTION IF EXISTS store.compute_variant_combination_key(BIGINT);
DROP FUNCTION IF EXISTS store.set_variant_attr_updated_at();
DROP FUNCTION IF EXISTS store.slugify_variant_text(TEXT);

-- 6. Drop new indexes & columns from existing tables
DROP INDEX IF EXISTS store.idx_product_variants_sku_unique;
DROP INDEX IF EXISTS store.idx_product_variants_combo_unique;
DROP INDEX IF EXISTS store.idx_product_variants_product_available;
DROP INDEX IF EXISTS store.idx_order_items_variant_id;

ALTER TABLE store.order_items
    DROP COLUMN IF EXISTS variant_attributes_snapshot,
    DROP COLUMN IF EXISTS sku_snapshot;

ALTER TABLE store.product_variants
    DROP COLUMN IF EXISTS sku,
    DROP COLUMN IF EXISTS is_available,
    DROP COLUMN IF EXISTS combination_key,
    DROP COLUMN IF EXISTS updated_at;

-- 7. Drop new normalized tables in reverse FK dependency order
DROP TABLE IF EXISTS store.product_variant_attribute_values CASCADE;
DROP TABLE IF EXISTS store.product_variant_attributes CASCADE;
DROP TABLE IF EXISTS store.variant_attribute_values CASCADE;
DROP TABLE IF EXISTS store.variant_attributes CASCADE;

NOTIFY pgrst, 'reload schema';

COMMIT;
