-- ============================================================================
-- Nature Hug — Incremental Migration: Exclusive Promo Codes
-- File: supabase/migrations/20261228000003_exclusive_promo_codes.sql
-- ============================================================================
-- SAFE, INCREMENTAL, IDEMPOTENT
--
-- What this migration does:
--   1. Adds `is_exclusive BOOLEAN NOT NULL DEFAULT false` to `store.promo_codes`.
--   2. Preserves all existing promo codes (they default to `is_exclusive = false`).
--   3. Adds a partial index for fast lookup of exclusive promo codes.
--   4. Reloads PostgREST schema cache.
-- ============================================================================

BEGIN;

ALTER TABLE store.promo_codes
    ADD COLUMN IF NOT EXISTS is_exclusive BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_promo_codes_is_exclusive
    ON store.promo_codes (is_exclusive)
    WHERE is_exclusive = true;

NOTIFY pgrst, 'reload schema';

COMMIT;
