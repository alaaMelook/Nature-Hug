-- ============================================================================
-- Nature Hug — Incremental Migration: Variant Listing Visibility
-- File: supabase/migrations/20261228000004_variant_show_in_listing.sql
-- ============================================================================
-- SAFE, INCREMENTAL, IDEMPOTENT
--
-- What this migration does:
--   1. Adds `show_in_listing BOOLEAN NOT NULL DEFAULT true` to store.product_variants.
--        - true  = variant appears as its own card on Home/Shop listings AND inside the product page.
--        - false = variant is hidden from Home/Shop listing cards, but still selectable inside the parent product page.
--   2. Updates store.products_view_en and store.products_view_ar so:
--        - Variants with show_in_listing = false do NOT create separate listing cards.
--        - If a product has NO variants with show_in_listing = true (e.g., all variants are hidden from listing),
--          the parent product itself appears as ONE clean card (when p.is_visible = true).
--   3. Preserves all existing data (defaults to true so nothing disappears unexpectedly).
-- ============================================================================

BEGIN;

ALTER TABLE store.product_variants
    ADD COLUMN IF NOT EXISTS show_in_listing BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_product_variants_show_in_listing
    ON store.product_variants (product_id, show_in_listing, is_visible);

-- Refresh English listing view
CREATE OR REPLACE VIEW store.products_view_en AS
SELECT
    p.id,
    p.id AS product_id,
    v.id AS variant_id,
    COALESCE(v.name_en, p.name, '') AS name,
    COALESCE(v.description_en, p.description) AS description,
    COALESCE(v.price, p.price, 0) AS price,
    COALESCE(v.stock, p.stock, 0) AS stock,
    COALESCE(v.discount, p.discount) AS discount,
    COALESCE(NULLIF(trim(v.image), ''), p.image_url) AS image,
    c.name_en AS category_name,
    p.skin_type,
    COALESCE(v.slug, p.slug) AS slug,
    p.product_type,
    COALESCE(v.created_at, p.created_at) AS created_at,
    COALESCE(rv.avg_rating, 0) AS avg_rating,
    COALESCE(v.sort_order, p.sort_order, 0) AS sort_order
FROM store.products p
LEFT JOIN store.product_variants v
    ON v.product_id = p.id
   AND COALESCE(v.is_visible, true) = true
   AND COALESCE(v.show_in_listing, true) = true
LEFT JOIN LATERAL (
    SELECT trunc(avg(r.rating))::integer AS avg_rating
    FROM store.reviews r
    WHERE r.product_id = p.id
) rv ON true
LEFT JOIN store.categories c ON c.id = p.category_id
WHERE (
    (v.id IS NOT NULL AND COALESCE(v.is_visible, true) = true AND COALESCE(v.show_in_listing, true) = true)
    OR (
        v.id IS NULL
        AND COALESCE(p.is_visible, false) = true
        AND NOT EXISTS (
            SELECT 1
            FROM store.product_variants v2
            WHERE v2.product_id = p.id
              AND COALESCE(v2.is_visible, true) = true
              AND COALESCE(v2.show_in_listing, true) = true
        )
    )
);

-- Refresh Arabic listing view
CREATE OR REPLACE VIEW store.products_view_ar AS
SELECT
    p.id,
    p.id AS product_id,
    v.id AS variant_id,
    COALESCE(v.name_ar, p.name_ar, '') AS name,
    COALESCE(v.description_ar, p.description_ar) AS description,
    COALESCE(v.price, p.price, 0) AS price,
    COALESCE(v.stock, p.stock, 0) AS stock,
    COALESCE(v.discount, p.discount) AS discount,
    COALESCE(NULLIF(trim(v.image), ''), p.image_url) AS image,
    c.name_en AS category_name,
    p.skin_type,
    COALESCE(v.slug, p.slug) AS slug,
    p.product_type,
    COALESCE(v.created_at, p.created_at) AS created_at,
    COALESCE(rv.avg_rating::numeric, 0.0) AS avg_rating,
    COALESCE(v.sort_order, p.sort_order, 0) AS sort_order
FROM store.products p
LEFT JOIN store.product_variants v
    ON v.product_id = p.id
   AND COALESCE(v.is_visible, true) = true
   AND COALESCE(v.show_in_listing, true) = true
LEFT JOIN LATERAL (
    SELECT trunc(avg(r.rating))::integer AS avg_rating
    FROM store.reviews r
    WHERE r.product_id = p.id
) rv ON true
LEFT JOIN store.categories c ON c.id = p.category_id
WHERE (
    (v.id IS NOT NULL AND COALESCE(v.is_visible, true) = true AND COALESCE(v.show_in_listing, true) = true)
    OR (
        v.id IS NULL
        AND COALESCE(p.is_visible, false) = true
        AND NOT EXISTS (
            SELECT 1
            FROM store.product_variants v2
            WHERE v2.product_id = p.id
              AND COALESCE(v2.is_visible, true) = true
              AND COALESCE(v2.show_in_listing, true) = true
        )
    )
);

GRANT SELECT ON store.products_view_en TO anon, authenticated, service_role;
GRANT SELECT ON store.products_view_ar TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
