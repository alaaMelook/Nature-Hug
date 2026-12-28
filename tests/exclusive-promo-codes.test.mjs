/**
 * Nature Hug — Exclusive Promo Code Tests
 * Pure Node.js test suite (no external framework required).
 * Run with: node tests/exclusive-promo-codes.test.mjs
 */

let passed = 0;
let failed = 0;

function assert(label, condition, detail = "") {
    if (condition) {
        console.log(`  ✅  ${label}`);
        passed++;
    } else {
        console.error(`  ❌  ${label}${detail ? ` — ${detail}` : ""}`);
        failed++;
    }
}

function assertEqual(label, actual, expected, tolerance = 0.001) {
    const ok = typeof actual === "number" && typeof expected === "number"
        ? Math.abs(actual - expected) <= tolerance
        : JSON.stringify(actual) === JSON.stringify(expected);
    assert(label, ok, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function section(name) {
    console.log(`\n── ${name} ──`);
}

// ─── Mirror pure functions from lib/utils/promoCalculations.ts ───────────────
function hasExclusivePromo(promoCodes) {
    return Boolean(promoCodes && promoCodes.some((p) => p.is_exclusive === true));
}

function getActiveExclusivePromo(promoCodes) {
    if (!promoCodes) return null;
    return promoCodes.find((p) => p.is_exclusive === true) || null;
}

function getOriginalItemUnitPrice(item) {
    const isBundle = item.slug?.startsWith("bundle-") || item.product_type === "bundle";
    if (isBundle && item.original_price && item.original_price > item.price) {
        return item.original_price;
    }
    return item.price ?? 0;
}

function getItemUnitPriceForCalculation(item, exclusiveActive) {
    if (exclusiveActive) return getOriginalItemUnitPrice(item);
    const isBundle = item.slug?.startsWith("bundle-") || item.product_type === "bundle";
    if (isBundle) return item.price ?? 0;
    return Math.max(0, (item.price ?? 0) - (item.discount ?? 0));
}

function computeCartSubtotal(items, exclusiveActive) {
    return items.reduce(
        (sum, item) => sum + getItemUnitPriceForCalculation(item, exclusiveActive) * (item.quantity ?? 1),
        0
    );
}

function resolvePromoStacking(existingPromos, newPromo) {
    if (existingPromos.some((p) => p.code.toLowerCase() === newPromo.code.toLowerCase())) {
        return { allowed: false, promoCodes: existingPromos, replacedExisting: false, reason: "ALREADY_APPLIED" };
    }
    if (getActiveExclusivePromo(existingPromos)) {
        return { allowed: false, promoCodes: existingPromos, replacedExisting: false, reason: "EXCLUSIVE_ACTIVE" };
    }
    if (newPromo.is_exclusive) {
        return { allowed: true, promoCodes: [newPromo], replacedExisting: existingPromos.length > 0 };
    }
    return { allowed: true, promoCodes: [...existingPromos, newPromo], replacedExisting: false };
}

function recalculatePromoDiscounts(promoCodes, subtotal) {
    const exclusive = getActiveExclusivePromo(promoCodes);
    const activeList = exclusive ? [exclusive] : promoCodes;
    let remaining = subtotal;
    const afterFixed = activeList.map((p) => {
        if (p.amount_off && p.amount_off > 0) {
            const discountValue = Math.min(p.amount_off, remaining);
            remaining -= discountValue;
            return { ...p, discount: discountValue };
        }
        return { ...p, discount: 0 };
    });
    return afterFixed.map((p) => {
        if (p.percentage_off && p.percentage_off > 0 && !p.amount_off) {
            const discountValue = remaining * (p.percentage_off / 100);
            remaining -= discountValue;
            return { ...p, discount: discountValue };
        }
        return p;
    });
}

// ─── Sample Data ─────────────────────────────────────────────────────────────
const cartItems = [
    // Regular product: original 300, sale/product discount 50 => normal effective 250
    { slug: "body-butter", price: 300, discount: 50, quantity: 1 },
    // Bundle: original 700, bundle price 600 => normal effective 600
    { slug: "bundle-glow", product_type: "bundle", price: 600, original_price: 700, discount: 100, quantity: 1 },
];

const regularPromo10 = { id: 1, code: "SAVE10", percentage_off: 10, amount_off: 0, is_exclusive: false };
const regularAuto50 = { id: 2, code: "AUTO50", percentage_off: 0, amount_off: 50, auto_apply: true, is_exclusive: false };
const exclusivePromo25 = { id: 3, code: "VIP25", percentage_off: 25, amount_off: 0, is_exclusive: true };
const exclusiveFixed200 = { id: 4, code: "FLAT200", percentage_off: 0, amount_off: 200, is_exclusive: true };

// ─── Test 1: Non-exclusive promo codes preserve existing behavior ────────────
section("Test 1 – Non-exclusive promo codes (stacking + product/bundle discounts preserved)");
{
    const r1 = resolvePromoStacking([], regularAuto50);
    const r2 = resolvePromoStacking(r1.promoCodes, regularPromo10);
    assertEqual("Allows stacking two non-exclusive promos", r2.allowed, true);
    assertEqual("Both non-exclusive promos remain active", r2.promoCodes.length, 2);

    const exclusiveActive = hasExclusivePromo(r2.promoCodes);
    assertEqual("hasExclusivePromo is false", exclusiveActive, false);

    // Subtotal uses discounted item prices: (300 - 50) + 600 = 850
    const subtotal = computeCartSubtotal(cartItems, exclusiveActive);
    assertEqual("Subtotal keeps product & bundle discounts", subtotal, 850);

    // Sequential: 850 - 50 (AUTO50) = 800; 10% of 800 = 80 (SAVE10); total promo discount = 130
    const promos = recalculatePromoDiscounts(r2.promoCodes, subtotal);
    const totalPromoDiscount = promos.reduce((s, p) => s + p.discount, 0);
    assertEqual("Sequential stacked promo discount = 130", totalPromoDiscount, 130);
    assertEqual("Final total = 850 - 130 = 720", subtotal - totalPromoDiscount, 720);
}

// ─── Test 2: Applying exclusive promo clears existing promos & discounts ─────
section("Test 2 – Applying exclusive promo code resolves conflict and strips other discounts");
{
    const existing = [regularAuto50, regularPromo10];
    const res = resolvePromoStacking(existing, exclusivePromo25);
    assertEqual("Allowed to apply exclusive over existing", res.allowed, true);
    assertEqual("Replaced existing promos", res.replacedExisting, true);
    assertEqual("Only 1 promo remains active", res.promoCodes.length, 1);
    assertEqual("Active promo is VIP25", res.promoCodes[0].code, "VIP25");

    const exclusiveActive = hasExclusivePromo(res.promoCodes);
    assertEqual("hasExclusivePromo is true", exclusiveActive, true);

    // Subtotal uses ORIGINAL prices: 300 + 700 = 1000 (product discount 50 & bundle discount 100 stripped)
    const subtotal = computeCartSubtotal(cartItems, exclusiveActive);
    assertEqual("Subtotal uses original pre-discount prices (1000)", subtotal, 1000);

    const promos = recalculatePromoDiscounts(res.promoCodes, subtotal);
    assertEqual("Exclusive 25% of 1000 = 250", promos[0].discount, 250);
    assertEqual("Final total = 1000 - 250 = 750", subtotal - promos[0].discount, 750);
}

// ─── Test 3: Blocking additional promos when exclusive is already active ──────
section("Test 3 – Blocking any other promo code when exclusive is already active");
{
    const active = [exclusivePromo25];
    const tryManual = resolvePromoStacking(active, regularPromo10);
    assertEqual("Manual regular promo blocked", tryManual.allowed, false);
    assertEqual("Reason is EXCLUSIVE_ACTIVE", tryManual.reason, "EXCLUSIVE_ACTIVE");
    assertEqual("Exclusive promo stays untouched", tryManual.promoCodes.length, 1);

    const tryAuto = resolvePromoStacking(active, regularAuto50);
    assertEqual("Auto-apply promo blocked", tryAuto.allowed, false);

    const tryAnotherExclusive = resolvePromoStacking(active, exclusiveFixed200);
    assertEqual("Second exclusive promo also blocked", tryAnotherExclusive.allowed, false);
}

// ─── Test 4: Exclusive fixed-amount promo capped at original subtotal ─────────
section("Test 4 – Exclusive fixed-amount promo calculation");
{
    const singleItem = [{ slug: "lip-gloss", price: 170, discount: 20, quantity: 1 }];
    const subtotal = computeCartSubtotal(singleItem, true);
    assertEqual("Original price used (170, not 150)", subtotal, 170);

    const promos = recalculatePromoDiscounts([exclusiveFixed200], subtotal);
    assertEqual("Fixed 200 discount capped at 170", promos[0].discount, 170);
    assertEqual("Final total = 0", subtotal - promos[0].discount, 0);
}

// ─── Summary ─────────────────────────────────────────────────────────────────
console.log(`\n════════════════════════════════════════`);
console.log(`  Results: ${passed} passed, ${failed} failed`);
console.log(`════════════════════════════════════════\n`);
process.exit(failed > 0 ? 1 : 0);
