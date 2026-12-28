import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import type {
    VariantAttribute,
    VariantAttributeValue,
    VariantAttributeAssignment,
    ProductVariantAttribute,
} from "@/domain/entities/database/variantAttribute";
import {
    buildCombinationKey,
    formatVariantLabel,
    slugifyVariantSegment,
} from "@/lib/utils/variantCombinations";

/**
 * Checks whether the multi-attribute migration tables exist.
 * Allows graceful fallback on environments where the SQL migration hasn't run yet.
 */
function isMissingTableError(error: any): boolean {
    if (!error) return false;
    const msg = String(error.message || "").toLowerCase();
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        error.code === "42703" ||
        msg.includes("does not exist") ||
        msg.includes("could not find the table")
    );
}

/**
 * Fetches all global variant attributes with their ordered values.
 */
export async function fetchAllVariantAttributes(options: {
    includeInactive?: boolean;
} = {}): Promise<VariantAttribute[]> {
    const { includeInactive = false } = options;

    let attrQuery = supabaseAdmin
        .schema("store")
        .from("variant_attributes")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });

    if (!includeInactive) {
        attrQuery = attrQuery.eq("is_active", true);
    }

    const { data: attrs, error: attrErr } = await attrQuery;
    if (attrErr) {
        if (isMissingTableError(attrErr)) return [];
        throw attrErr;
    }
    if (!attrs || attrs.length === 0) return [];

    let valQuery = supabaseAdmin
        .schema("store")
        .from("variant_attribute_values")
        .select("*")
        .in("attribute_id", attrs.map((a: any) => a.id))
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });

    if (!includeInactive) {
        valQuery = valQuery.eq("is_active", true);
    }

    const { data: values, error: valErr } = await valQuery;
    if (valErr && !isMissingTableError(valErr)) throw valErr;

    const valuesByAttr = new Map<number, VariantAttributeValue[]>();
    for (const val of (values || []) as VariantAttributeValue[]) {
        const list = valuesByAttr.get(val.attribute_id) || [];
        list.push(val);
        valuesByAttr.set(val.attribute_id, list);
    }

    return (attrs as VariantAttribute[]).map((a) => ({
        ...a,
        values: valuesByAttr.get(a.id) || [],
    }));
}

/**
 * Fetches assigned variant attributes and per-variant attribute value maps for a product.
 */
export async function fetchProductVariantMetadata(
    client: any,
    productId: number,
    variantIds: number[]
): Promise<{
    assignedAttributes: (ProductVariantAttribute & {
        slug: string;
        name_en: string;
        name_ar?: string | null;
    })[];
    variantValuesMap: Record<number, VariantAttributeAssignment[]>;
}> {
    const assignedAttributes: (ProductVariantAttribute & {
        slug: string;
        name_en: string;
        name_ar?: string | null;
    })[] = [];
    const variantValuesMap: Record<number, VariantAttributeAssignment[]> = {};

    const { data: pvaRows, error: pvaErr } = await client
        .schema("store")
        .from("product_variant_attributes")
        .select("id, product_id, attribute_id, sort_order, is_required, variant_attributes(id, slug, name_en, name_ar, sort_order, is_active)")
        .eq("product_id", productId)
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });

    if (pvaErr) {
        if (isMissingTableError(pvaErr)) {
            return { assignedAttributes: [], variantValuesMap: {} };
        }
        console.warn("[variantAttributeService] pvaRows error:", pvaErr.message);
        return { assignedAttributes: [], variantValuesMap: {} };
    }

    for (const row of pvaRows || []) {
        const attr = row.variant_attributes as any;
        if (!attr) continue;
        assignedAttributes.push({
            id: row.id,
            product_id: row.product_id,
            attribute_id: row.attribute_id,
            sort_order: row.sort_order ?? 0,
            is_required: row.is_required ?? true,
            slug: attr.slug,
            name_en: attr.name_en,
            name_ar: attr.name_ar ?? attr.name_en,
            attribute: attr,
        });
    }

    if (variantIds.length === 0) {
        return { assignedAttributes, variantValuesMap };
    }

    const { data: pvavRows, error: pvavErr } = await client
        .schema("store")
        .from("product_variant_attribute_values")
        .select(
            "variant_id, attribute_id, attribute_value_id, variant_attributes(id, slug, name_en, name_ar, sort_order), variant_attribute_values(id, slug, value_en, value_ar, sort_order)"
        )
        .in("variant_id", variantIds);

    if (pvavErr) {
        if (!isMissingTableError(pvavErr)) {
            console.warn("[variantAttributeService] pvavRows error:", pvavErr.message);
        }
        return { assignedAttributes, variantValuesMap };
    }

    const orderMap = new Map<number, number>();
    for (const attr of assignedAttributes) {
        orderMap.set(attr.attribute_id, attr.sort_order);
    }

    for (const row of pvavRows || []) {
        const attr = row.variant_attributes as any;
        const val = row.variant_attribute_values as any;
        if (!attr || !val) continue;
        const list = variantValuesMap[row.variant_id] || [];
        list.push({
            attribute_id: attr.id,
            attribute_slug: attr.slug,
            attribute_name_en: attr.name_en,
            attribute_name_ar: attr.name_ar ?? attr.name_en,
            value_id: val.id,
            value_slug: val.slug,
            value_en: val.value_en,
            value_ar: val.value_ar ?? val.value_en,
        });
        variantValuesMap[row.variant_id] = list;
    }

    // Sort each variant's assignments according to product attribute sort_order
    for (const vid of Object.keys(variantValuesMap)) {
        variantValuesMap[Number(vid)].sort((a, b) => {
            const oa = orderMap.get(a.attribute_id) ?? 999;
            const ob = orderMap.get(b.attribute_id) ?? 999;
            return oa - ob || a.attribute_id - b.attribute_id;
        });
    }

    return { assignedAttributes, variantValuesMap };
}

/**
 * Replaces the attributes assigned to a product.
 */
export async function syncProductVariantAttributes(
    productId: number,
    attributes: { attribute_id: number; sort_order?: number; is_required?: boolean }[]
): Promise<void> {
    const clean = attributes.filter((a) => Number(a.attribute_id) > 0);
    const desiredIds = clean.map((a) => Number(a.attribute_id));

    // Delete attributes no longer assigned
    const { data: existing, error: fetchErr } = await supabaseAdmin
        .schema("store")
        .from("product_variant_attributes")
        .select("id, attribute_id")
        .eq("product_id", productId);

    if (fetchErr) {
        if (isMissingTableError(fetchErr)) return;
        throw fetchErr;
    }

    const toDeleteIds = (existing || [])
        .filter((row: any) => !desiredIds.includes(Number(row.attribute_id)))
        .map((row: any) => row.id);

    if (toDeleteIds.length > 0) {
        const { error: delErr } = await supabaseAdmin
            .schema("store")
            .from("product_variant_attributes")
            .delete()
            .in("id", toDeleteIds);
        if (delErr) throw delErr;
    }

    if (clean.length > 0) {
        const upsertRows = clean.map((a, idx) => ({
            product_id: productId,
            attribute_id: Number(a.attribute_id),
            sort_order: a.sort_order ?? idx,
            is_required: a.is_required ?? true,
        }));

        const { error: upsertErr } = await supabaseAdmin
            .schema("store")
            .from("product_variant_attributes")
            .upsert(upsertRows, { onConflict: "product_id,attribute_id" });
        if (upsertErr) throw upsertErr;
    }
}

/**
 * Syncs a single variant's attribute values and updates combination_key + legacy type_en/type_ar.
 */
export async function syncVariantAttributeValues(
    variantId: number,
    assignments: VariantAttributeAssignment[]
): Promise<{ combinationKey: string | null; typeEn: string; typeAr: string }> {
    const clean = (assignments || []).filter(
        (a) => Number(a.attribute_id) > 0 && Number(a.value_id) > 0
    );

    const combinationKey = clean.length > 0
        ? buildCombinationKey(clean.map((a) => Number(a.value_id)))
        : null;
    const typeEn = formatVariantLabel(clean, "en", " / ");
    const typeAr = formatVariantLabel(clean, "ar", " / ");

    const { error: delErr } = await supabaseAdmin
        .schema("store")
        .from("product_variant_attribute_values")
        .delete()
        .eq("variant_id", variantId);

    if (delErr) {
        if (isMissingTableError(delErr)) {
            return { combinationKey, typeEn, typeAr };
        }
        throw delErr;
    }

    if (clean.length > 0) {
        const insertRows = clean.map((a) => ({
            variant_id: variantId,
            attribute_id: Number(a.attribute_id),
            attribute_value_id: Number(a.value_id),
        }));

        const { error: insErr } = await supabaseAdmin
            .schema("store")
            .from("product_variant_attribute_values")
            .insert(insertRows);
        if (insErr) throw insErr;
    }

    // Update combination_key and legacy type_en/type_ar defensively
    await supabaseAdmin
        .schema("store")
        .from("product_variants")
        .update({
            combination_key: combinationKey,
            ...(typeEn ? { type_en: typeEn } : {}),
            ...(typeAr ? { type_ar: typeAr } : {}),
        })
        .eq("id", variantId);

    return { combinationKey, typeEn, typeAr };
}

/**
 * Helper to create a clean unique attribute/value slug.
 */
export function normalizeAttributeSlug(rawSlug: string | undefined | null, fallbackName: string): string {
    const base = slugifyVariantSegment(rawSlug || fallbackName);
    return base || `attr-${Date.now()}`;
}
