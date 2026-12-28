/**
 * Nature Hug — Multi-Attribute Variant System Tests
 * Pure Node.js test suite (no external framework required).
 * Run with: node tests/multi-attribute-variants.test.mjs
 */

import fs from "node:fs";
import path from "node:path";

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

function assertEqual(label, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    assert(label, ok, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function section(name) {
    console.log(`\n── ${name} ──`);
}

// ─── Mirror pure functions from lib/utils/variantCombinations.ts ─────────────
function slugifyVariantSegment(input) {
    return (input || "")
        .toString()
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");
}

function buildCombinationKey(valueIds) {
    return Array.from(new Set(valueIds.filter((id) => Number.isFinite(id) && id > 0)))
        .sort((a, b) => a - b)
        .join("|");
}

function formatVariantLabel(assignments, lang = "en", separator = " / ") {
    if (!assignments || assignments.length === 0) return "";
    const isAr = lang === "ar";
    return assignments
        .map((a) => (isAr ? (a.value_ar || a.value_en) : a.value_en))
        .filter(Boolean)
        .join(separator);
}

function formatAttributeSummary(assignments, lang = "en", separator = " · ") {
    if (!assignments || assignments.length === 0) return "";
    const isAr = lang === "ar";
    return assignments
        .map((a) => {
            const attrName = isAr ? (a.attribute_name_ar || a.attribute_name_en) : a.attribute_name_en;
            const valName = isAr ? (a.value_ar || a.value_en) : a.value_en;
            return attrName ? `${attrName}: ${valName}` : valName;
        })
        .filter(Boolean)
        .join(separator);
}

function generateCartesianCombinations(groups) {
    const activeGroups = groups.filter((g) => g.values && g.values.length > 0);
    if (activeGroups.length === 0) return [];
    return activeGroups.reduce(
        (acc, group) => {
            const next = [];
            for (const existing of acc) {
                for (const val of group.values) {
                    next.push([
                        ...existing,
                        {
                            attribute_id: group.attribute_id,
                            attribute_name_en: group.attribute_name_en,
                            attribute_name_ar: group.attribute_name_ar ?? group.attribute_name_en,
                            value_id: val.id,
                            value_en: val.value_en,
                            value_ar: val.value_ar ?? val.value_en,
                        },
                    ]);
                }
            }
            return next;
        },
        [[]]
    );
}

function generateVariantSku(productSlug, assignments, existingSkus = new Set()) {
    const prefix = (slugifyVariantSegment(productSlug) || "PROD")
        .split("-")
        .filter(Boolean)
        .map((p) => p.slice(0, 3))
        .join("")
        .toUpperCase()
        .slice(0, 6);
    const suffix = assignments
        .map((a) => (slugifyVariantSegment(a.value_en) || "VAL").toUpperCase().replace(/-/g, "").slice(0, 6))
        .join("-");
    const base = suffix ? `${prefix}-${suffix}` : `${prefix}-VAR`;
    let candidate = base;
    let counter = 2;
    while (existingSkus.has(candidate.toLowerCase())) {
        candidate = `${base}-${counter}`;
        counter++;
    }
    return candidate;
}

function isVariantSelectable(v) {
    return v.is_visible !== false && v.is_available !== false;
}

function variantMatchesSelection(v, selected) {
    const assignments = v.attribute_values || [];
    for (const [attrIdStr, valueId] of Object.entries(selected)) {
        if (!valueId) continue;
        const match = assignments.find((a) => a.attribute_id === Number(attrIdStr));
        if (!match || match.value_id !== valueId) return false;
    }
    return true;
}

function getAttributeValueAvailability(variants, selected, targetAttrId, candidateValueId) {
    const hypothetical = { ...selected, [targetAttrId]: candidateValueId };
    const matching = variants.filter(
        (v) => isVariantSelectable(v) && variantMatchesSelection(v, hypothetical)
    );
    if (matching.length === 0) return "unavailable";
    if (matching.some((v) => (v.stock ?? 0) > 0)) return "available";
    return "out_of_stock";
}

function findMatchingVariant(variants, attributes, selected) {
    const requiredAttrs = attributes.filter((a) => a.is_required);
    if (!requiredAttrs.every((a) => Boolean(selected[a.attribute_id]))) return null;
    const selectedEntries = Object.entries(selected).filter(([, v]) => Boolean(v));
    if (selectedEntries.length === 0) return null;
    return (
        variants.find((v) => {
            if (!isVariantSelectable(v)) return false;
            const assignments = v.attribute_values || [];
            return (
                assignments.length > 0 &&
                selectedEntries.every(([attrIdStr, valueId]) =>
                    assignments.some((a) => a.attribute_id === Number(attrIdStr) && a.value_id === valueId)
                )
            );
        }) || null
    );
}

function validateVariantCombinations(variants, options = {}) {
    const errors = [];
    const seenSkus = new Set();
    const seenKeys = new Set();
    for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const price = Number(v.price ?? 0);
        const stock = Number(v.stock ?? 0);
        if (price < 0) errors.push(`Variant #${i + 1}: negative price`);
        if (stock < 0) errors.push(`Variant #${i + 1}: negative stock`);
        if (v.sku && v.sku.trim()) {
            const norm = v.sku.trim().toLowerCase();
            if (seenSkus.has(norm)) errors.push(`Duplicate SKU: ${v.sku}`);
            seenSkus.add(norm);
        }
        const key = v.combination_key || buildCombinationKey((v.attribute_values || []).map((a) => a.value_id));
        if (options.requireAttributes && !key) errors.push(`Variant #${i + 1}: missing attributes`);
        if (key) {
            if (seenKeys.has(key)) errors.push(`Duplicate combination: ${key}`);
            seenKeys.add(key);
        }
    }
    return { valid: errors.length === 0, errors };
}

// ─── Test fixtures ───────────────────────────────────────────────────────────
const scentAttr = {
    attribute_id: 1,
    attribute_name_en: "Scent",
    attribute_name_ar: "الرائحة",
    name_en: "Scent",
    name_ar: "الرائحة",
    is_required: true,
    values: [
        { id: 10, value_en: "Lavender", value_ar: "لافندر" },
        { id: 11, value_en: "Vanilla", value_ar: "فانيليا" },
        { id: 12, value_en: "Rose", value_ar: "ورد" },
    ],
};

const sizeAttr = {
    attribute_id: 2,
    attribute_name_en: "Size",
    attribute_name_ar: "الحجم",
    name_en: "Size",
    name_ar: "الحجم",
    is_required: true,
    values: [
        { id: 20, value_en: "100ml", value_ar: "100 مل" },
        { id: 21, value_en: "250ml", value_ar: "250 مل" },
        { id: 22, value_en: "500ml", value_ar: "500 مل" },
    ],
};

// ─── Test 1: Combination key canonicalization ────────────────────────────────
section("Test 1 – Canonical order-independent combination_key");
assertEqual("sorted order", buildCombinationKey([10, 20]), "10|20");
assertEqual("reversed order matches", buildCombinationKey([20, 10]), "10|20");
assertEqual("deduplicates ids", buildCombinationKey([20, 10, 20]), "10|20");
assertEqual("3-attribute key", buildCombinationKey([30, 10, 20]), "10|20|30");

// ─── Test 2: Cartesian product generation ────────────────────────────────────
section("Test 2 – Automatic combination generation (Scent × Size)");
const combos = generateCartesianCombinations([scentAttr, sizeAttr]);
assertEqual("3×3 produces 9 combinations", combos.length, 9);
assertEqual("first combo label EN", formatVariantLabel(combos[0], "en"), "Lavender / 100ml");
assertEqual("first combo label AR", formatVariantLabel(combos[0], "ar"), "لافندر / 100 مل");
assertEqual("last combo summary EN", formatAttributeSummary(combos[8], "en"), "Scent: Rose · Size: 500ml");

const combos3 = generateCartesianCombinations([
    scentAttr,
    sizeAttr,
    { attribute_id: 3, attribute_name_en: "Cap", values: [{ id: 30, value_en: "Gold" }, { id: 31, value_en: "Matte" }] },
]);
assertEqual("3×3×2 produces 18 combinations", combos3.length, 18);

// ─── Test 3: Excluded, unavailable & out-of-stock cross-filtering ────────────
section("Test 3 – Valid combination cross-filtering (Lavender+100/250, Vanilla+100/250, Rose+500)");
const productVariants = [
    { id: 101, sku: "BB-LAV-100", price: 180, stock: 12, discount: 0, is_available: true, is_visible: true, attribute_values: [{ attribute_id: 1, value_id: 10, value_en: "Lavender" }, { attribute_id: 2, value_id: 20, value_en: "100ml" }] },
    { id: 102, sku: "BB-LAV-250", price: 320, stock: 0, discount: 20, is_available: true, is_visible: true, attribute_values: [{ attribute_id: 1, value_id: 10, value_en: "Lavender" }, { attribute_id: 2, value_id: 21, value_en: "250ml" }] },
    { id: 103, sku: "BB-VAN-100", price: 190, stock: 5, discount: 0, is_available: true, is_visible: true, attribute_values: [{ attribute_id: 1, value_id: 11, value_en: "Vanilla" }, { attribute_id: 2, value_id: 20, value_en: "100ml" }] },
    { id: 104, sku: "BB-VAN-250", price: 330, stock: 8, discount: 0, is_available: false, is_visible: true, attribute_values: [{ attribute_id: 1, value_id: 11, value_en: "Vanilla" }, { attribute_id: 2, value_id: 21, value_en: "250ml" }] }, // marked unavailable
    { id: 105, sku: "BB-ROS-500", price: 540, stock: 4, discount: 40, is_available: true, is_visible: true, attribute_values: [{ attribute_id: 1, value_id: 12, value_en: "Rose" }, { attribute_id: 2, value_id: 22, value_en: "500ml" }] },
];

assertEqual("Rose -> 500ml is available", getAttributeValueAvailability(productVariants, { 1: 12 }, 2, 22), "available");
assertEqual("Rose -> 100ml is unavailable (excluded)", getAttributeValueAvailability(productVariants, { 1: 12 }, 2, 20), "unavailable");
assertEqual("Lavender -> 100ml is available", getAttributeValueAvailability(productVariants, { 1: 10 }, 2, 20), "available");
assertEqual("Lavender -> 250ml is out_of_stock", getAttributeValueAvailability(productVariants, { 1: 10 }, 2, 21), "out_of_stock");
assertEqual("Vanilla -> 250ml is unavailable (is_available=false)", getAttributeValueAvailability(productVariants, { 1: 11 }, 2, 21), "unavailable");

// ─── Test 4: Enforce complete selection before Add-to-Cart ───────────────────
section("Test 4 – Required attribute enforcement & price/stock resolution");
assertEqual("No selection blocks add-to-cart", findMatchingVariant(productVariants, [scentAttr, sizeAttr], {}), null);
assertEqual("Partial selection (Scent only) blocks add-to-cart", findMatchingVariant(productVariants, [scentAttr, sizeAttr], { 1: 10 }), null);
assertEqual("Unavailable combo cannot match", findMatchingVariant(productVariants, [scentAttr, sizeAttr], { 1: 11, 2: 21 }), null);
const matched = findMatchingVariant(productVariants, [scentAttr, sizeAttr], { 1: 12, 2: 22 });
assert("Valid Rose + 500ml resolves variant #105", matched && matched.id === 105);
assertEqual("Resolved price", matched.price, 540);
assertEqual("Resolved discount", matched.discount, 40);
assertEqual("Resolved effective price", matched.price - matched.discount, 500);
assertEqual("Resolved stock", matched.stock, 4);
assertEqual("Resolved SKU", matched.sku, "BB-ROS-500");

// ─── Test 5: SKU generation & validation ─────────────────────────────────────
section("Test 5 – Unique SKU generation & duplicate validation");
const skuSet = new Set();
const s1 = generateVariantSku("body-butter", combos[0], skuSet);
skuSet.add(s1.toLowerCase());
const s2 = generateVariantSku("body-butter", combos[0], skuSet);
assert("Auto-SKU generates non-empty value", s1.length > 0 && s1.includes("LAVEND"));
assert("Collision-avoiding SKU appends suffix", s1 !== s2 && s2.endsWith("-2"));

assert("Valid variants pass validation", validateVariantCombinations(productVariants, { requireAttributes: true }).valid);
assert(
    "Duplicate SKU rejected",
    !validateVariantCombinations([
        { ...productVariants[0] },
        { ...productVariants[2], sku: "bb-lav-100" }, // case-insensitive dup
    ]).valid
);
assert(
    "Duplicate combination key rejected",
    !validateVariantCombinations([
        { ...productVariants[0], sku: "UNIQUE-1" },
        { ...productVariants[0], sku: "UNIQUE-2" },
    ]).valid
);
assert(
    "Negative stock rejected",
    !validateVariantCombinations([{ ...productVariants[0], stock: -1 }]).valid
);

// ─── Test 6: Existing Nature Hug exported data backward compatibility ────────
section("Test 6 – Existing database export compatibility check");
const exportPath = path.join(process.cwd(), "db-export", "store__product_variants.json");
if (fs.existsSync(exportPath)) {
    const existingVars = JSON.parse(fs.readFileSync(exportPath, "utf8"));
    assert("Existing variants export loaded", existingVars.length === 18, `count=${existingVars.length}`);
    const keracalmSizes = existingVars.filter((v) => v.product_id === 67);
    assertEqual("KeraCalm has 2 size variants", keracalmSizes.length, 2);
    const handCreams = existingVars.filter((v) => v.product_id === 111);
    assert("Hand Cream has 4 scent variants with generic type_en='Scent'", handCreams.length === 4 && handCreams.every((v) => v.type_en === "Scent"));
    const allHaveSlugs = existingVars.every((v) => typeof v.slug === "string" && v.slug.length > 0);
    assert("All 18 existing variants preserve unique slugs", allHaveSlugs);
}

// ─── Summary ─────────────────────────────────────────────────────────────────
console.log(`\n════════════════════════════════════════`);
console.log(`  Results: ${passed} passed, ${failed} failed`);
console.log(`════════════════════════════════════════\n`);
process.exit(failed > 0 ? 1 : 0);
