import type {
    VariantAttributeAssignment,
    ProductAttributeGroupView,
} from "@/domain/entities/database/variantAttribute";

export interface CombinableVariant {
    id?: number;
    price?: number;
    stock?: number;
    discount?: number | null;
    sku?: string | null;
    is_available?: boolean;
    is_visible?: boolean;
    combination_key?: string | null;
    attribute_values?: VariantAttributeAssignment[];
}

/**
 * Normalizes any text into a lowercase URL/slug-safe segment.
 */
export function slugifyVariantSegment(input: string): string {
    return (input || "")
        .toString()
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");
}

/**
 * Computes a canonical, order-independent combination key from attribute value IDs.
 * Mirrors PostgreSQL `store.compute_variant_combination_key()`.
 */
export function buildCombinationKey(valueIds: number[]): string {
    const uniqueSorted = Array.from(
        new Set(valueIds.filter((id) => Number.isFinite(id) && id > 0))
    ).sort((a, b) => a - b);
    return uniqueSorted.join("|");
}

/**
 * Computes combination key from an array of attribute assignments.
 */
export function getCombinationKeyFromAssignments(
    assignments?: VariantAttributeAssignment[] | null
): string {
    if (!assignments || assignments.length === 0) return "";
    return buildCombinationKey(assignments.map((a) => a.value_id));
}

/**
 * Formats a concise human-readable label for a variant's attribute values.
 * Example: "Lavender / 100ml" or "لافندر / 100مل"
 */
export function formatVariantLabel(
    assignments?: VariantAttributeAssignment[] | null,
    lang: string = "en",
    separator: string = " / "
): string {
    if (!assignments || assignments.length === 0) return "";
    const isAr = lang === "ar";
    return assignments
        .map((a) => (isAr ? (a.value_ar || a.value_en) : a.value_en))
        .filter(Boolean)
        .join(separator);
}

/**
 * Formats key-value summary string.
 * Example: "Scent: Lavender · Size: 100ml"
 */
export function formatAttributeSummary(
    assignments?: VariantAttributeAssignment[] | null,
    lang: string = "en",
    separator: string = " · "
): string {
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

/**
 * Generates the Cartesian product of attribute value arrays.
 * Each returned element is an array of VariantAttributeAssignment (one per attribute).
 */
export function generateCartesianCombinations(
    groups: {
        attribute_id: number;
        attribute_slug?: string;
        attribute_name_en: string;
        attribute_name_ar?: string | null;
        values: {
            id: number;
            slug?: string;
            value_en: string;
            value_ar?: string | null;
        }[];
    }[]
): VariantAttributeAssignment[][] {
    const activeGroups = groups.filter((g) => g.values && g.values.length > 0);
    if (activeGroups.length === 0) return [];

    return activeGroups.reduce<VariantAttributeAssignment[][]>(
        (acc, group) => {
            const next: VariantAttributeAssignment[][] = [];
            for (const existingCombo of acc) {
                for (const val of group.values) {
                    next.push([
                        ...existingCombo,
                        {
                            attribute_id: group.attribute_id,
                            attribute_slug: group.attribute_slug,
                            attribute_name_en: group.attribute_name_en,
                            attribute_name_ar: group.attribute_name_ar ?? group.attribute_name_en,
                            value_id: val.id,
                            value_slug: val.slug,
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

/**
 * Generates a unique, readable SKU from a product slug/prefix and attribute assignments.
 */
export function generateVariantSku(
    productSlug: string,
    assignments: VariantAttributeAssignment[],
    existingSkus: Set<string> = new Set()
): string {
    const prefix = (slugifyVariantSegment(productSlug) || "PROD")
        .split("-")
        .filter(Boolean)
        .map((part) => part.slice(0, 3))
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

/**
 * Returns whether a variant combination is considered valid/selectable on storefront.
 */
export function isVariantSelectable(variant: CombinableVariant): boolean {
    if (variant.is_visible === false) return false;
    if (variant.is_available === false) return false;
    return true;
}

/**
 * Checks whether a variant matches a partial or complete map of selected attributeId -> valueId.
 */
export function variantMatchesSelection(
    variant: CombinableVariant,
    selected: Record<number, number | undefined>
): boolean {
    const assignments = variant.attribute_values || [];
    for (const [attrIdStr, valueId] of Object.entries(selected)) {
        if (!valueId) continue;
        const attrId = Number(attrIdStr);
        const match = assignments.find((a) => a.attribute_id === attrId);
        if (!match || match.value_id !== valueId) {
            return false;
        }
    }
    return true;
}

/**
 * Returns status for a specific candidate attribute value given the user's other current selections.
 * - `available`: at least one selectable variant with stock > 0 matches
 * - `out_of_stock`: at least one selectable variant matches, but all matching have stock <= 0
 * - `unavailable`: no selectable combination exists with the current other selections
 */
export function getAttributeValueAvailability(
    variants: CombinableVariant[],
    selected: Record<number, number | undefined>,
    targetAttributeId: number,
    candidateValueId: number
): "available" | "out_of_stock" | "unavailable" {
    const hypothetical: Record<number, number | undefined> = {
        ...selected,
        [targetAttributeId]: candidateValueId,
    };

    const matching = variants.filter(
        (v) => isVariantSelectable(v) && variantMatchesSelection(v, hypothetical)
    );

    if (matching.length === 0) return "unavailable";
    if (matching.some((v) => (v.stock ?? 0) > 0)) return "available";
    return "out_of_stock";
}

/**
 * Finds the exact variant matching ALL required attributes (and all currently selected attributes).
 * Returns null if any required attribute is unselected or if no selectable combination matches.
 */
export function findMatchingVariant<T extends CombinableVariant>(
    variants: T[],
    attributes: ProductAttributeGroupView[],
    selected: Record<number, number | undefined>
): T | null {
    const requiredAttrs = attributes.filter((a) => a.is_required);
    const allRequiredSelected = requiredAttrs.every((a) => Boolean(selected[a.attribute_id]));
    if (!allRequiredSelected) return null;

    const selectedEntries = Object.entries(selected).filter(([, v]) => Boolean(v));
    if (selectedEntries.length === 0) return null;

    return (
        variants.find((v) => {
            if (!isVariantSelectable(v)) return false;
            const assignments = v.attribute_values || [];
            if (assignments.length === 0) return false;
            return selectedEntries.every(([attrIdStr, valueId]) => {
                const attrId = Number(attrIdStr);
                return assignments.some((a) => a.attribute_id === attrId && a.value_id === valueId);
            });
        }) || null
    );
}

/**
 * Returns the list of required attributes that the customer has not yet selected.
 */
export function getMissingRequiredAttributes(
    attributes: ProductAttributeGroupView[],
    selected: Record<number, number | undefined>
): ProductAttributeGroupView[] {
    return attributes.filter((a) => a.is_required && !selected[a.attribute_id]);
}

/**
 * Validates a list of variant combinations before saving in admin or API.
 */
export function validateVariantCombinations(
    variants: CombinableVariant[],
    options: { requireAttributes?: boolean; mainPrice?: number } = {}
): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const seenSkus = new Set<string>();
    const seenKeys = new Set<string>();

    for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const label = `#${i + 1}${v.sku ? ` (${v.sku})` : ""}`;

        const price = Number(v.price ?? 0);
        const stock = Number(v.stock ?? 0);
        const discount = Number(v.discount ?? 0);

        if (Number.isNaN(price) || price < 0) {
            errors.push(`Variant ${label}: price must be 0 or greater.`);
        }
        if (Number.isNaN(stock) || stock < 0) {
            errors.push(`Variant ${label}: stock must be 0 or greater.`);
        }
        if (Number.isNaN(discount) || discount < 0) {
            errors.push(`Variant ${label}: discount must be 0 or greater.`);
        }

        if (v.sku && v.sku.trim().length > 0) {
            const normSku = v.sku.trim().toLowerCase();
            if (seenSkus.has(normSku)) {
                errors.push(`Duplicate SKU detected: "${v.sku.trim()}".`);
            }
            seenSkus.add(normSku);
        }

        const key = v.combination_key || getCombinationKeyFromAssignments(v.attribute_values);
        if (options.requireAttributes && !key) {
            errors.push(`Variant ${label}: missing attribute combination values.`);
        }
        if (key) {
            if (seenKeys.has(key)) {
                errors.push(`Duplicate attribute combination detected on variant ${label}.`);
            }
            seenKeys.add(key);
        }
    }

    if (variants.length > 0 && !(options.mainPrice && options.mainPrice > 0)) {
        const activeVariants = variants.filter((v) => v.is_available !== false && v.is_visible !== false);
        if (activeVariants.length > 0 && activeVariants.some((v) => Number(v.price ?? 0) <= 0)) {
            errors.push("All available variants must have a price greater than 0 when main product price is 0.");
        }
    }

    return { valid: errors.length === 0, errors };
}

/**
 * Builds ProductAttributeGroupView[] from raw assigned attributes + variants for the storefront.
 * Only includes attribute values that actually appear in at least one visible variant.
 */
export function buildProductAttributeGroups(
    productAttributes: {
        attribute_id: number;
        slug: string;
        name_en: string;
        name_ar?: string | null;
        sort_order: number;
        is_required: boolean;
    }[],
    variants: CombinableVariant[],
    lang: string = "en"
): ProductAttributeGroupView[] {
    const isAr = lang === "ar";
    const visibleVariants = variants.filter((v) => v.is_visible !== false);

    return productAttributes
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.attribute_id - b.attribute_id)
        .map((attr) => {
            const valueMap = new Map<
                number,
                {
                    id: number;
                    slug: string;
                    value: string;
                    value_en: string;
                    value_ar?: string | null;
                    sort_order: number;
                }
            >();

            for (const v of visibleVariants) {
                for (const a of v.attribute_values || []) {
                    if (a.attribute_id === attr.attribute_id && !valueMap.has(a.value_id)) {
                        valueMap.set(a.value_id, {
                            id: a.value_id,
                            slug: a.value_slug || slugifyVariantSegment(a.value_en),
                            value: isAr ? (a.value_ar || a.value_en) : a.value_en,
                            value_en: a.value_en,
                            value_ar: a.value_ar ?? a.value_en,
                            sort_order: 0,
                        });
                    }
                }
            }

            return {
                attribute_id: attr.attribute_id,
                slug: attr.slug,
                name: isAr ? (attr.name_ar || attr.name_en) : attr.name_en,
                name_en: attr.name_en,
                name_ar: attr.name_ar ?? attr.name_en,
                sort_order: attr.sort_order ?? 0,
                is_required: attr.is_required ?? true,
                values: Array.from(valueMap.values()),
            };
        })
        .filter((g) => g.values.length > 0);
}
