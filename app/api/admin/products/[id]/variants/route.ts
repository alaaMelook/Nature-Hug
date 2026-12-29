import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import {
    fetchProductVariantMetadata,
    syncProductVariantAttributes,
    syncVariantAttributeValues,
} from "@/lib/services/variantAttributeService";
import {
    buildCombinationKey,
    formatVariantLabel,
    slugifyVariantSegment,
    validateVariantCombinations,
} from "@/lib/utils/variantCombinations";

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const productId = Number(id);
        if (!Number.isFinite(productId) || productId <= 0) {
            return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
        }

        const { data: variants, error: varErr } = await supabaseAdmin
            .schema("store")
            .from("product_variants")
            .select("*")
            .eq("product_id", productId)
            .order("id", { ascending: true });

        if (varErr) throw varErr;

        const variantIds = (variants || []).map((v: any) => v.id);
        const { assignedAttributes, variantValuesMap } = await fetchProductVariantMetadata(
            supabaseAdmin,
            productId,
            variantIds
        );

        return NextResponse.json({
            product_id: productId,
            variant_attributes: assignedAttributes,
            variants: (variants || []).map((v: any) => ({
                ...v,
                is_available: v.is_available ?? v.is_visible ?? true,
                is_visible: v.is_visible ?? true,
                show_in_listing: v.show_in_listing !== false,
                attribute_values: variantValuesMap[v.id] || [],
            })),
        });
    } catch (error: any) {
        console.error("[API] GET /api/admin/products/[id]/variants error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to fetch product variants" },
            { status: 500 }
        );
    }
}

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const productId = Number(id);
        if (!Number.isFinite(productId) || productId <= 0) {
            return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
        }

        const body = await request.json();
        const assignedAttrs = Array.isArray(body.variant_attributes) ? body.variant_attributes : [];
        const variants = Array.isArray(body.variants) ? body.variants : [];

        // Fetch product slug & price for validation and slug generation
        const { data: product, error: prodErr } = await supabaseAdmin
            .schema("store")
            .from("products")
            .select("id, slug, price, name, name_ar")
            .eq("id", productId)
            .maybeSingle();

        if (prodErr) throw prodErr;
        if (!product) {
            return NextResponse.json({ error: "Product not found" }, { status: 404 });
        }

        // Validate combinations
        const validation = validateVariantCombinations(variants, {
            requireAttributes: assignedAttrs.length > 0,
            mainPrice: Number(product.price || 0),
        });
        if (!validation.valid) {
            return NextResponse.json({ error: validation.errors.join(" "), errors: validation.errors }, { status: 400 });
        }

        // 1. Sync assigned product attributes
        await syncProductVariantAttributes(productId, assignedAttrs);

        // 2. Load existing variants for this product
        const { data: existingVariants } = await supabaseAdmin
            .schema("store")
            .from("product_variants")
            .select("id, slug")
            .eq("product_id", productId);
        const existingIds = new Set<number>((existingVariants || []).map((v: any) => Number(v.id)));
        const keptIds = new Set<number>();

        const savedVariants: any[] = [];

        for (const variant of variants) {
            const attrValues = Array.isArray(variant.attribute_values) ? variant.attribute_values : [];
            const comboKey = attrValues.length > 0
                ? buildCombinationKey(attrValues.map((a: any) => Number(a.value_id)))
                : (variant.combination_key || null);
            const typeEn = formatVariantLabel(attrValues, "en", " / ") || variant.type_en || "";
            const typeAr = formatVariantLabel(attrValues, "ar", " / ") || variant.type_ar || "";

            const payload: Record<string, any> = {
                name_en: String(variant.name_en || "").trim() || `${product.name || "Product"} ${typeEn}`.trim(),
                name_ar: String(variant.name_ar || "").trim() || `${product.name_ar || product.name || ""} ${typeAr}`.trim(),
                price: Number(variant.price || 0),
                stock: Math.max(0, Math.floor(Number(variant.stock || 0))),
                discount: Number(variant.discount || 0),
                description_en: variant.description_en || "",
                description_ar: variant.description_ar || "",
                type_en: typeEn,
                type_ar: typeAr,
                sku: variant.sku ? String(variant.sku).trim() : null,
                is_available: variant.is_available !== false,
                is_visible: variant.is_visible !== false,
                show_in_listing: variant.show_in_listing !== false,
                combination_key: comboKey,
                image: variant.image && String(variant.image).trim() ? String(variant.image).trim() : null,
                gallery: Array.isArray(variant.gallery) ? variant.gallery.filter(Boolean) : [],
            };

            const existingId = Number(variant.id);
            let variantId: number;

            if (existingId > 0 && existingIds.has(existingId)) {
                const { error: updErr } = await supabaseAdmin
                    .schema("store")
                    .from("product_variants")
                    .update({
                        ...payload,
                        ...(variant.slug ? { slug: String(variant.slug).trim() } : {}),
                    })
                    .eq("id", existingId)
                    .eq("product_id", productId);
                if (updErr) {
                    if (updErr.code === "23505") {
                        return NextResponse.json({ error: `Conflict updating variant: ${updErr.message}` }, { status: 409 });
                    }
                    throw updErr;
                }
                variantId = existingId;
            } else {
                const baseSlug = slugifyVariantSegment(
                    variant.slug || `${product.slug}-${typeEn || Date.now()}`
                );
                const uniqueSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
                const { data: inserted, error: insErr } = await supabaseAdmin
                    .schema("store")
                    .from("product_variants")
                    .insert({
                        product_id: productId,
                        slug: variant.slug ? String(variant.slug).trim() : uniqueSlug,
                        ...payload,
                    })
                    .select("id")
                    .single();
                if (insErr) {
                    if (insErr.code === "23505") {
                        return NextResponse.json({ error: `Duplicate SKU, slug, or combination: ${insErr.message}` }, { status: 409 });
                    }
                    throw insErr;
                }
                variantId = inserted.id;
            }

            keptIds.add(variantId);

            if (attrValues.length > 0) {
                await syncVariantAttributeValues(variantId, attrValues);
            }

            savedVariants.push({ id: variantId, ...payload, attribute_values: attrValues });
        }

        // 3. Safely handle removed/excluded variants:
        //    If referenced by historical order_items -> mark unavailable & hidden (preserve history!)
        //    Otherwise -> delete cleanly
        const removedIds = Array.from(existingIds).filter((eid) => !keptIds.has(eid));
        for (const rid of removedIds) {
            const { count } = await supabaseAdmin
                .schema("store")
                .from("order_items")
                .select("id", { count: "exact", head: true })
                .eq("variant_id", rid);

            if ((count || 0) > 0) {
                await supabaseAdmin
                    .schema("store")
                    .from("product_variants")
                    .update({ is_available: false, is_visible: false })
                    .eq("id", rid);
            } else {
                await supabaseAdmin
                    .schema("store")
                    .from("product_variants")
                    .delete()
                    .eq("id", rid);
            }
        }

        return NextResponse.json({
            success: true,
            product_id: productId,
            variants: savedVariants,
        });
    } catch (error: any) {
        console.error("[API] PUT /api/admin/products/[id]/variants error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to save product variants" },
            { status: 500 }
        );
    }
}
