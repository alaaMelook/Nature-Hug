/**
 * Pure promo-code and exclusive-discount calculation helpers.
 * Shared across CartProvider, Checkout screens, Admin order creation, and tests.
 */

export const EXCLUSIVE_PROMO_MESSAGE =
    "An exclusive promo code has been applied. No other discounts can be combined with this offer.";

export interface PromoLike {
    id: number;
    code: string;
    discount?: number;
    free_shipping?: boolean;
    is_bogo?: boolean;
    percentage_off?: number;
    amount_off?: number;
    auto_apply?: boolean;
    is_exclusive?: boolean;
}

export interface CartItemLike {
    price: number;
    original_price?: number | null;
    discount?: number | null;
    quantity: number;
    slug?: string;
    product_type?: string;
}

export function hasExclusivePromo(promoCodes?: PromoLike[] | null): boolean {
    return Boolean(promoCodes && promoCodes.some((p) => p.is_exclusive === true));
}

export function getActiveExclusivePromo<T extends PromoLike>(promoCodes?: T[] | null): T | null {
    if (!promoCodes) return null;
    return promoCodes.find((p) => p.is_exclusive === true) || null;
}

/**
 * Returns the original (pre-discount) unit price for an item.
 * - For bundles: `original_price` if higher than `price`, else `price`.
 * - For regular items: `price`.
 */
export function getOriginalItemUnitPrice(item: CartItemLike): number {
    const isBundle = item.slug?.startsWith("bundle-") || item.product_type === "bundle";
    if (isBundle && item.original_price && item.original_price > item.price) {
        return item.original_price;
    }
    return item.price ?? 0;
}

/**
 * Returns the effective unit price for an item before promo codes.
 * When `exclusiveActive` is true, all product-level & bundle discounts are stripped
 * so only the exclusive promo code discount applies.
 */
export function getItemUnitPriceForCalculation(
    item: CartItemLike,
    exclusiveActive: boolean
): number {
    if (exclusiveActive) {
        return getOriginalItemUnitPrice(item);
    }
    const isBundle = item.slug?.startsWith("bundle-") || item.product_type === "bundle";
    if (isBundle) {
        return item.price ?? 0;
    }
    return Math.max(0, (item.price ?? 0) - (item.discount ?? 0));
}

/**
 * Computes subtotal for promo calculation.
 * When `exclusiveActive` is true, uses original pre-discount prices.
 */
export function computeCartSubtotal(
    items: CartItemLike[],
    exclusiveActive: boolean
): number {
    return items.reduce(
        (sum, item) => sum + getItemUnitPriceForCalculation(item, exclusiveActive) * (item.quantity ?? 1),
        0
    );
}

/**
 * Resolves which promo codes remain active when applying `newPromo` onto `existingPromos`.
 * - If an exclusive promo is already active (and it's a different code), blocks stacking.
 * - If `newPromo` is exclusive, replaces all existing promos (including auto-apply) with `[newPromo]`.
 * - Otherwise appends `newPromo` normally.
 */
export function resolvePromoStacking<T extends PromoLike>(
    existingPromos: T[],
    newPromo: T
): { allowed: boolean; promoCodes: T[]; replacedExisting: boolean; reason?: string } {
    const alreadyApplied = existingPromos.some(
        (p) => p.code.toLowerCase() === newPromo.code.toLowerCase()
    );
    if (alreadyApplied) {
        return {
            allowed: false,
            promoCodes: existingPromos,
            replacedExisting: false,
            reason: "ALREADY_APPLIED",
        };
    }

    const existingExclusive = getActiveExclusivePromo(existingPromos);
    if (existingExclusive) {
        return {
            allowed: false,
            promoCodes: existingPromos,
            replacedExisting: false,
            reason: "EXCLUSIVE_ACTIVE",
        };
    }

    if (newPromo.is_exclusive) {
        return {
            allowed: true,
            promoCodes: [newPromo],
            replacedExisting: existingPromos.length > 0,
        };
    }

    return {
        allowed: true,
        promoCodes: [...existingPromos, newPromo],
        replacedExisting: false,
    };
}

/**
 * Recalculates sequential promo discounts on a list of promos against a given subtotal.
 * If an exclusive promo is present, only that exclusive promo is kept.
 */
export function recalculatePromoDiscounts<T extends PromoLike>(
    promoCodes: T[],
    subtotal: number
): T[] {
    const exclusive = getActiveExclusivePromo(promoCodes);
    const activeList = exclusive ? [exclusive] : promoCodes;

    let remaining = subtotal;

    // First pass: fixed amount discounts
    const afterFixed = activeList.map((p) => {
        if (p.amount_off && p.amount_off > 0) {
            const discountValue = Math.min(p.amount_off, remaining);
            remaining -= discountValue;
            return { ...p, discount: discountValue };
        }
        return { ...p, discount: 0 };
    });

    // Second pass: percentage discounts on remaining amount
    return afterFixed.map((p) => {
        if (p.percentage_off && p.percentage_off > 0 && !p.amount_off) {
            const discountValue = remaining * (p.percentage_off / 100);
            remaining -= discountValue;
            return { ...p, discount: discountValue };
        }
        return p;
    });
}
