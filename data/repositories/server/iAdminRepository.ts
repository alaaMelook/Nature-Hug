import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import { AdminRepository } from "@/domain/repositories/adminRepository";
import { OrderDetailsView } from "@/domain/entities/views/admin/orderDetailsView";
import { DashboardStats } from "@/domain/entities/views/admin/dashboardMetricsView";
import { Material } from "@/domain/entities/database/material";
import { ProductAdminView } from "@/domain/entities/views/admin/productAdminView";
import { Category } from "@/domain/entities/database/category";
import { ReviewAdminView } from "@/domain/entities/views/admin/reviewAdminView";
import { PromoCode } from "@/domain/entities/database/promoCode";
import { Bazaar } from "@/domain/entities/database/bazaar";
import { BazaarExpense } from "@/domain/entities/database/bazaarExpense";
import { Governorate } from "@/domain/entities/database/governorate";
import { AccountReportView, ProductSalesReport, ReportSummary } from "@/domain/entities/views/admin/reportViews";
import { BundleAdminView, BundleItemView } from "@/domain/entities/views/admin/bundleAdminView";

function decorateAdminOrder(order: any) {
    if (!order) return order;
    const noteText = order.note || order.order_notes || '';
    if (typeof noteText === 'string' && noteText.includes('__bundle_meta__:')) {
        const bundleMetaMatch = noteText.match(/__bundle_meta__:(.+)$/m);
        if (bundleMetaMatch && bundleMetaMatch[1]) {
            try {
                const parsed = JSON.parse(bundleMetaMatch[1]);
                order.bundle_metadata = (parsed || []).map((b: any) => ({
                    ...b,
                    raw_name: b.name,
                    name: b.name ? b.name.replace(/\s*\([^)]+\)$/, '').trim() : b.name,
                    total_discount: b.total_discount ? Math.round(b.total_discount * 100) / 100 : 0
                }));
            } catch (e) {
                console.error("[IAdminRepository] Error parsing bundle_metadata:", e);
            }
        }
        const cleanNote = noteText.replace(/\n?__bundle_meta__:.+$/m, '').trim();
        if ('note' in order) order.note = cleanNote || null;
        if ('order_notes' in order) order.order_notes = cleanNote || null;
    }
    return order;
}

export class IAdminServerRepository implements AdminRepository {
    async getOrderDetails(): Promise<OrderDetailsView[]> {
        console.log("[IAdminRepository] getOrderDetails called.");
        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .rpc("select_from_view", { view_name: 'order_details' })


        console.log("[IAdminRepository] getOrderDetails result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] getOrderDetails error:", error);
            throw error;
        }
        const orders = data || [];
        return orders.map(decorateAdminOrder);
    }

    async getOrderById(id: string): Promise<OrderDetailsView | null> {
        console.log(`[IAdminRepository] getOrderById called for id: ${id}`);
        const { data, error } = await supabaseAdmin.schema('admin')
            .from('order_details')
            .select('*')
            .eq('order_id', id)
            .maybeSingle();

        if (error) {
            console.error("[IAdminRepository] getOrderById error:", error);
            throw error;
        }

        return decorateAdminOrder(data);
    }

    async getOrderByAwb(awb: string): Promise<OrderDetailsView | null> {
        console.log(`[IAdminRepository] getOrderByAwb called for awb: ${awb}`);
        const { data, error } = await supabaseAdmin.schema('admin')
            .from('order_details')
            .select('*')
            .eq('awb', awb)
            .maybeSingle();

        if (error) {
            console.error("[IAdminRepository] getOrderByAwb error:", error);
            throw error;
        }

        return decorateAdminOrder(data);
    }

    async getDashboardMetrics(startDate: string,
        endDate: string
    ): Promise<DashboardStats> {
        console.log("[IAdminRepository] getDashboardMetrics called.");
        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .rpc('get_dashboard_stats', { start_date: startDate, end_date: endDate })
            .single();
        console.log("[IAdminRepository] getDashboardMetrics result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] getDashboardMetrics error:", error);
            throw error;
        }
        return data as DashboardStats;
    }

    async getAllMaterials(): Promise<Material[]> {
        console.log("[IAdminRepository] getAllMaterials called.");

        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .from("materials")
            .select('*');

        console.log("[IAdminRepository] getAllMaterials result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] getAllMaterials error:", error);
            throw error;
        }
        return data || [];
    }

    async addMaterial(material: Partial<Material>): Promise<void> {
        console.log("[IAdminRepository] addMaterial called with material:", material);

        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .from("materials")
            .insert(material);

        console.log("[IAdminRepository] addMaterial result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] addMaterial error:", error);
            throw error;
        }
    }
    async updateMaterial(material: Partial<Material>): Promise<void> {
        console.log("[IAdminRepository] updateMaterial called with material:", material);
        const { id, ...updateData } = material;
        if (!material.id) {
            console.error("[IAdminRepository] updateMaterial error: material id is required");
            throw new Error("material id is required");
        }

        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .from("materials")
            .update(updateData)
            .eq('id', id);

        console.log("[IAdminRepository] updateMaterial result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] updateMaterial error:", error);
            throw error;
        }
    }
    async deleteMaterial(id: number): Promise<void> {
        console.log("[IAdminRepository] deleteMaterial called with id:", id);

        const { data, status, statusText, error } = await supabaseAdmin.schema('admin')
            .from("materials")
            .delete()
            .eq('id', id);

        console.log("[IAdminRepository] deleteMaterial result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] deleteMaterial error:", error);
            throw error;
        }
    }

    async createProduct(product: ProductAdminView): Promise<number> {
        console.log("[IAdminRepository] createProduct called with product:", product);


        // Deduct materials from stock
        try {
            const materialsToUpdate = new Map<number, number>();

            // Helper to accumulate usage
            const addUsage = (matId: number, amountPerUnit: number, units: number) => {
                const total = amountPerUnit * units;
                const current = materialsToUpdate.get(matId) || 0;
                materialsToUpdate.set(matId, current + total);
            };

            // 1. Main Product Materials
            if (product.stock > 0 && product.materials) {
                for (const mat of product.materials) {
                    addUsage(mat.id, (mat.grams_used || 0), product.stock);
                }
            }

            // 2. Variant Materials
            if (product.variants) {
                for (const variant of product.variants) {
                    if (variant.stock > 0 && variant.materials) {
                        for (const mat of variant.materials) {
                            addUsage(mat.id, (mat.grams_used || 0), variant.stock);
                        }
                    }
                }
            }

            // 3. Perform Updates
            if (materialsToUpdate.size > 0) {
                console.log("[IAdminRepository] Deducting materials:", Object.fromEntries(materialsToUpdate));

                // Fetch current stocks for involved materials
                const { data: currentMaterials, error: fetchError } = await supabaseAdmin.schema('admin')
                    .from("materials")
                    .select('id, stock_grams')
                    .in('id', Array.from(materialsToUpdate.keys()));

                if (fetchError) {
                    console.error("[IAdminRepository] Error fetching materials for deduction:", fetchError);
                } else if (currentMaterials) {
                    for (const mat of currentMaterials) {
                        const deduction = materialsToUpdate.get(mat.id) || 0;
                        const newStock = Math.max(0, (mat.stock_grams || 0) - deduction);

                        await supabaseAdmin.schema('admin')
                            .from("materials")
                            .update({ stock_grams: newStock })
                            .eq('id', mat.id);
                    }
                }
            }
            const {
                data,
                status,
                statusText,
                error
            } = await supabaseAdmin.schema('admin').rpc('create_product', { product_data: product });

            console.log("[IAdminRepository] createProduct result:", { data, status, statusText });

            if (error) {
                console.error("[IAdminRepository] createProduct error:", error);
                throw error;
            }

            // Persist multi-attribute metadata (assigned attributes, SKUs, availability, combination values)
            const newProductId = Number(data);
            if (newProductId > 0) {
                try {
                    const {
                        syncProductVariantAttributes,
                        syncVariantAttributeValues,
                    } = await import("@/lib/services/variantAttributeService");
                    const { buildCombinationKey, formatVariantLabel } = await import("@/lib/utils/variantCombinations");

                    if (product.variant_attributes && product.variant_attributes.length > 0) {
                        await syncProductVariantAttributes(newProductId, product.variant_attributes);
                    }

                    if (product.variants && product.variants.length > 0) {
                        // Fetch newly created variant IDs by slug
                        const { data: createdVars } = await supabaseAdmin
                            .schema('store')
                            .from('product_variants')
                            .select('id, slug')
                            .eq('product_id', newProductId);

                        const slugToId = new Map<string, number>();
                        for (const cv of createdVars || []) {
                            if (cv.slug) slugToId.set(cv.slug, cv.id);
                        }

                        for (const variant of product.variants) {
                            const vid = slugToId.get(variant.slug);
                            if (!vid) continue;
                            const attrs = variant.attribute_values || [];
                            const comboKey = attrs.length > 0
                                ? buildCombinationKey(attrs.map(a => Number(a.value_id)))
                                : (variant.combination_key || null);
                            const typeEn = formatVariantLabel(attrs, 'en', ' / ') || variant.type_en || '';
                            const typeAr = formatVariantLabel(attrs, 'ar', ' / ') || variant.type_ar || '';

                            const { error: createMetaErr } = await supabaseAdmin
                                .schema('store')
                                .from('product_variants')
                                .update({
                                    sku: variant.sku ? String(variant.sku).trim() : null,
                                    is_available: variant.is_available !== false,
                                    is_visible: variant.is_visible !== false,
                                    show_in_listing: variant.show_in_listing !== false,
                                    combination_key: comboKey,
                                    ...(typeEn ? { type_en: typeEn } : {}),
                                    ...(typeAr ? { type_ar: typeAr } : {}),
                                })
                                .eq('id', vid);

                            if (createMetaErr) {
                                await supabaseAdmin
                                    .schema('store')
                                    .from('product_variants')
                                    .update({
                                        sku: variant.sku ? String(variant.sku).trim() : null,
                                        is_available: variant.is_available !== false,
                                        is_visible: variant.is_visible !== false,
                                        combination_key: comboKey,
                                        ...(typeEn ? { type_en: typeEn } : {}),
                                        ...(typeAr ? { type_ar: typeAr } : {}),
                                    })
                                    .eq('id', vid);
                            }

                            if (attrs.length > 0) {
                                await syncVariantAttributeValues(vid, attrs);
                            }
                        }
                    }
                } catch (attrErr) {
                    console.warn("[IAdminRepository] Multi-attribute sync skipped after createProduct:", attrErr);
                }
            }

            return data;

        } catch (deductionError) {
            console.error("[IAdminRepository] Error deducting material stock:", deductionError);
            throw deductionError;
            // We don't throw here to avoid failing the product creation if stock deduction fails, 
            // but in a real app we might want a transaction or compensation action.
        }


    }

    async updateProduct(product: ProductAdminView): Promise<number> {
        console.log("[IAdminRepository] updateProduct called with product:", product);

        // 1. Update main product fields directly (avoids gallery type mismatch in RPC)
        // Also update legacy category_id for backwards compatibility with store views
        const primaryCategoryId = product.category_ids && product.category_ids.length > 0
            ? product.category_ids[0]
            : null;

        const { error: productError } = await supabaseAdmin.schema('store')
            .from('products')
            .update({
                name: product.name_en,
                name_ar: product.name_ar,
                description: product.description_en || '',
                description_ar: product.description_ar || '',
                price: product.price,
                discount: product.discount || 0,
                stock: product.stock || 0,
                category_id: primaryCategoryId, // Keep legacy column updated for backwards compatibility
                image_url: product.image || '',
                slug: product.slug,
                skin_type: product.skin_type || 'normal',
                product_type: product.product_type || 'normal',
                highlight_en: product.highlight_en || '',
                highlight_ar: product.highlight_ar || '',
                faq_en: product.faq_en || {},
                faq_ar: product.faq_ar || {},
                gallery: product.gallery || [],
                is_visible: product.visible ?? true
            })
            .eq('id', product.product_id);

        if (productError) {
            console.error("[IAdminRepository] updateProduct error:", productError);
            throw productError;
        }


        // 1.5. Update product_categories junction table
        if (product.category_ids !== undefined) {
            // Delete existing category relationships first
            const { error: deleteError } = await supabaseAdmin.schema('store')
                .from('product_categories')
                .delete()
                .eq('product_id', product.product_id);

            if (deleteError) {
                console.error("[IAdminRepository] Error deleting categories:", deleteError);
            }

            // Insert new category relationships only if there are categories to add
            if (product.category_ids && product.category_ids.length > 0) {
                const categoryRecords = product.category_ids.map(categoryId => ({
                    product_id: product.product_id,
                    category_id: categoryId
                }));

                const { error: categoryError } = await supabaseAdmin.schema('store')
                    .from('product_categories')
                    .insert(categoryRecords)
                    .select();

                if (categoryError) {
                    console.error("[IAdminRepository] Error inserting categories:", categoryError);
                }
            }
        }

        // 2. Update main product materials
        if (product.materials && product.materials.length > 0) {
            // Track IDs for deletion
            const materialIds: number[] = [];

            for (const mat of product.materials) {
                console.log("[IAdminRepository] Updating material:", mat);

                if (mat.id && typeof mat.id === 'number' && mat.id > 0) {
                    // Update existing material link
                    const { error: matError } = await supabaseAdmin.schema('store')
                        .from('product_materials')
                        .update({
                            grams_used: mat.grams_used,
                            measurement_unit: mat.measurement_unit || 'gm'
                        })
                        .eq('id', mat.id);

                    if (matError) {
                        console.error("[IAdminRepository] Material update error:", matError);
                    } else {
                        console.log("[IAdminRepository] Material updated successfully, id:", mat.id);
                        materialIds.push(mat.id);
                    }
                } else {
                    // Upsert new material link (handles duplicate key)
                    const { data: newMat, error: insertError } = await supabaseAdmin.schema('store')
                        .from('product_materials')
                        .upsert({
                            product_id: product.product_id,
                            variant_id: null,
                            material_id: mat.material_id,
                            grams_used: mat.grams_used,
                            measurement_unit: mat.measurement_unit || 'gm'
                        }, { onConflict: 'product_id, variant_id, material_id' })
                        .select('id')
                        .single();

                    if (insertError) {
                        console.error("[IAdminRepository] Material insert error:", insertError);
                    } else {
                        console.log("[IAdminRepository] Material inserted successfully, id:", newMat?.id);
                        if (newMat?.id) materialIds.push(newMat.id);
                    }
                }
            }

            // Delete materials not in current list
            if (materialIds.length > 0) {
                await supabaseAdmin.schema('store')
                    .from('product_materials')
                    .delete()
                    .eq('product_id', product.product_id)
                    .is('variant_id', null)
                    .not('id', 'in', `(${materialIds.join(',')})`);
            }
        }

        // 3. Sync assigned product variant attributes & combinations
        const {
            syncProductVariantAttributes,
            syncVariantAttributeValues,
        } = await import("@/lib/services/variantAttributeService");
        const {
            buildCombinationKey,
            formatVariantLabel,
            slugifyVariantSegment,
        } = await import("@/lib/utils/variantCombinations");

        if (product.variant_attributes !== undefined) {
            try {
                await syncProductVariantAttributes(product.product_id, product.variant_attributes || []);
            } catch (attrErr) {
                console.warn("[IAdminRepository] Failed to sync product_variant_attributes:", attrErr);
            }
        }

        // Fetch existing variants (including archived/hidden ones!) so we can safely reuse/reactivate
        // matching rows by ID, combination_key, or slug instead of hitting product_variants_slug_key (23505).
        const { data: existingVarRows } = await supabaseAdmin.schema('store')
            .from('product_variants')
            .select('*')
            .eq('product_id', product.product_id);
        const existingVarIds = new Set<number>((existingVarRows || []).map((r: any) => Number(r.id)));
        const existingByComboKey = new Map<string, any>();
        const existingBySlug = new Map<string, any>();
        for (const r of existingVarRows || []) {
            if (r.combination_key) existingByComboKey.set(String(r.combination_key), r);
            if (r.slug) existingBySlug.set(String(r.slug).toLowerCase(), r);
        }

        // Helper: check if error is specifically a missing-column error (pre-migration fallback)
        const isMissingColErr = (err: any) =>
            err?.code === '42703' ||
            err?.code === 'PGRST204' ||
            String(err?.message || '').toLowerCase().includes('could not find the') ||
            String(err?.message || '').toLowerCase().includes('column') && String(err?.message || '').toLowerCase().includes('does not exist');

        const ensureUniqueVariantSlug = async (desiredSlug: string, excludeId?: number | null): Promise<string> => {
            const base = slugifyVariantSegment(desiredSlug) || `${product.slug}-${Date.now()}`;
            let candidate = base;
            let suffix = 2;
            for (let attempt = 0; attempt < 20; attempt++) {
                let q = supabaseAdmin.schema('store').from('product_variants').select('id').eq('slug', candidate);
                if (excludeId) q = q.neq('id', excludeId);
                const { data: conflict } = await q.maybeSingle();
                if (!conflict) return candidate;
                candidate = `${base}-${suffix}`;
                suffix++;
            }
            return `${base}-${Date.now()}`;
        };

        const variantIds: number[] = [];

        for (const variant of (product.variants || [])) {
            const attrValues = variant.attribute_values || [];
            const comboKey = attrValues.length > 0
                ? buildCombinationKey(attrValues.map(a => Number(a.value_id)))
                : (variant.combination_key || null);
            const typeEn = formatVariantLabel(attrValues, 'en', ' / ') || variant.type_en || '';
            const typeAr = formatVariantLabel(attrValues, 'ar', ' / ') || variant.type_ar || '';
            const rawSlug = variant.slug || `${product.slug}-${slugifyVariantSegment(typeEn) || Date.now()}`;

            // Match existing row for THIS product by:
            //   1. explicit id
            //   2. identical combination_key
            //   3. identical slug (e.g., previously archived/hidden combination regenerated by admin)
            let matchedExistingId: number | null = null;
            if (variant.id && existingVarIds.has(Number(variant.id))) {
                matchedExistingId = Number(variant.id);
            } else if (comboKey && existingByComboKey.has(comboKey)) {
                const candidate = existingByComboKey.get(comboKey);
                if (!variantIds.includes(Number(candidate.id))) {
                    matchedExistingId = Number(candidate.id);
                }
            } else if (rawSlug && existingBySlug.has(rawSlug.toLowerCase())) {
                const candidate = existingBySlug.get(rawSlug.toLowerCase());
                if (!variantIds.includes(Number(candidate.id))) {
                    matchedExistingId = Number(candidate.id);
                }
            }

            const finalSlug = await ensureUniqueVariantSlug(rawSlug, matchedExistingId);

            const basePayload: Record<string, any> = {
                name_en: variant.name_en,
                name_ar: variant.name_ar,
                price: variant.price,
                stock: variant.stock,
                discount: variant.discount || 0,
                description_en: variant.description_en || '',
                description_ar: variant.description_ar || '',
                type_en: typeEn,
                type_ar: typeAr,
                image: variant.image && variant.image.trim() ? variant.image.trim() : null,
                gallery: variant.gallery || [],
                slug: finalSlug,
                is_visible: variant.is_visible !== false,
            };

            const extendedPayload: Record<string, any> = {
                ...basePayload,
                sku: variant.sku ? String(variant.sku).trim() : null,
                is_available: variant.is_available !== false,
                show_in_listing: variant.show_in_listing !== false,
                combination_key: comboKey,
            };

            let targetVariantId: number | null = null;
            if (matchedExistingId) {
                // Update (or reactivate!) existing variant row — preserves ID and historical order links
                const { error: updErr } = await supabaseAdmin.schema('store')
                    .from('product_variants')
                    .update(extendedPayload)
                    .eq('id', matchedExistingId);

                if (updErr) {
                    if (isMissingColErr(updErr)) {
                        console.warn("[IAdminRepository] Extended variant update failed (missing column), retrying legacy columns:", updErr.message);
                        const { error: fallbackUpdErr } = await supabaseAdmin.schema('store')
                            .from('product_variants')
                            .update(basePayload)
                            .eq('id', matchedExistingId);
                        if (fallbackUpdErr) {
                            console.error("[IAdminRepository] Variant fallback update ERROR:", fallbackUpdErr);
                            throw fallbackUpdErr;
                        }
                    } else {
                        console.error("[IAdminRepository] Variant update ERROR:", updErr);
                        throw updErr;
                    }
                }
                targetVariantId = matchedExistingId;
            } else {
                // Insert genuinely NEW variant
                const { data: inserted, error: insErr } = await supabaseAdmin.schema('store')
                    .from('product_variants')
                    .insert({
                        product_id: product.product_id,
                        ...extendedPayload,
                    })
                    .select('id')
                    .single();

                if (insErr) {
                    if (isMissingColErr(insErr)) {
                        console.warn("[IAdminRepository] Extended variant insert failed (missing column), retrying legacy columns:", insErr.message);
                        const { data: fallbackIns, error: fallbackErr } = await supabaseAdmin.schema('store')
                            .from('product_variants')
                            .insert({
                                product_id: product.product_id,
                                ...basePayload,
                            })
                            .select('id')
                            .single();
                        if (fallbackErr) {
                            console.error("[IAdminRepository] Variant insert ERROR:", fallbackErr);
                            throw fallbackErr;
                        }
                        targetVariantId = fallbackIns?.id ?? null;
                    } else {
                        console.error("[IAdminRepository] Variant insert ERROR:", insErr);
                        throw insErr;
                    }
                } else {
                    targetVariantId = inserted?.id ?? null;
                }
            }

            if (targetVariantId) {
                variantIds.push(targetVariantId);

                // Sync multi-attribute value links
                if (attrValues.length > 0) {
                    try {
                        await syncVariantAttributeValues(targetVariantId, attrValues);
                    } catch (attrValErr) {
                        console.warn("[IAdminRepository] Failed to sync variant attribute values:", attrValErr);
                    }
                }

                // Update variant materials
                if (variant.materials && variant.materials.length > 0) {
                    const variantMaterialIds: number[] = [];

                    for (const mat of variant.materials) {
                        if (mat.id && typeof mat.id === 'number' && mat.id > 0) {
                            const { error: matError } = await supabaseAdmin.schema('store')
                                .from('product_materials')
                                .update({
                                    grams_used: mat.grams_used,
                                    measurement_unit: mat.measurement_unit || 'gm'
                                })
                                .eq('id', mat.id);

                            if (!matError) {
                                variantMaterialIds.push(mat.id);
                            }
                        } else {
                            const { data: newMat, error: insertError } = await supabaseAdmin.schema('store')
                                .from('product_materials')
                                .upsert({
                                    product_id: product.product_id,
                                    variant_id: targetVariantId,
                                    material_id: mat.material_id,
                                    grams_used: mat.grams_used,
                                    measurement_unit: mat.measurement_unit || 'gm'
                                }, { onConflict: 'product_id, variant_id, material_id' })
                                .select('id')
                                .single();

                            if (insertError) {
                                console.error("[IAdminRepository] Variant material insert ERROR:", insertError);
                            } else if (newMat?.id) {
                                variantMaterialIds.push(newMat.id);
                            }
                        }
                    }

                    // Delete variant materials not in current list
                    if (variantMaterialIds.length > 0) {
                        await supabaseAdmin.schema('store')
                            .from('product_materials')
                            .delete()
                            .eq('product_id', product.product_id)
                            .eq('variant_id', targetVariantId)
                            .not('id', 'in', `(${variantMaterialIds.join(',')})`);
                    }
                }
            }
        }

        // Safely exclude removed variants when editing (archive if referenced by orders, else delete)
        if (product.variants !== undefined) {
            const removedVariantIds = Array.from(existingVarIds).filter(id => !variantIds.includes(id));
            for (const rid of removedVariantIds) {
                const { count } = await supabaseAdmin.schema('store')
                    .from('order_items')
                    .select('id', { count: 'exact', head: true })
                    .eq('variant_id', rid);
                if ((count || 0) > 0) {
                    const { error: archErr } = await supabaseAdmin.schema('store')
                        .from('product_variants')
                        .update({ is_available: false, is_visible: false })
                        .eq('id', rid);
                    if (archErr) {
                        await supabaseAdmin.schema('store')
                            .from('product_variants')
                            .update({ is_visible: false })
                            .eq('id', rid);
                    }
                } else {
                    await supabaseAdmin.schema('store')
                        .from('product_variants')
                        .delete()
                        .eq('id', rid);
                }
            }
        }

        console.log("[IAdminRepository] updateProduct completed successfully");
        return product.product_id;
    }

    async deleteProduct(product: ProductAdminView): Promise<void> {
        console.log("[IAdminRepository] deleteProduct called with slug:", product.slug);
        const table = product.variant_id ? 'product_variants' : 'products';
        const {
            data,
            status,
            statusText,
            error
        } = await supabaseAdmin.schema('store').from(table).delete().eq('slug', product.slug);

        console.log("[IAdminRepository] deleteProduct result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] deleteProduct error:", error);
            throw error;
        }
        if (product.variant_id && product.variants.length <= 1) {
            const {
                data,
                status,
                statusText,
                error
            } = await supabaseAdmin.schema('store').from('products').delete().eq('id', product.product_id);
            console.log("[IAdminRepository] deleteProduct result:", { data, status, statusText });
            if (error) {
                console.error("[IAdminRepository] deleteProduct error:", error);
                throw error;
            }
        }
    }
    async createCategory(category: Partial<Category>): Promise<void> {
        console.log("[IProductRepository] createCategory called with:", category);
        const { error } = await supabaseAdmin.schema('store').from('categories').insert(category);
        if (error) {
            console.error("[IProductRepository] createCategory error:", error);
            throw error;
        }
    }

    async updateCategory(category: Partial<Category>): Promise<void> {
        console.log("[IAdminRepository] updateCategory called with:", category);
        const { id, ...updateData } = category;
        if (!id) {
            throw new Error("Category ID is required for update");
        }
        const { error } = await supabaseAdmin.schema('store')
            .from('categories')
            .update(updateData)
            .eq('id', id);
        if (error) {
            console.error("[IAdminRepository] updateCategory error:", error);
            throw error;
        }
    }

    async deleteCategory(id: number): Promise<void> {
        console.log("[IProductRepository] deleteCategory called with id:", id);
        const { error } = await supabaseAdmin.schema('store').from('categories').delete().eq('id', id);
        if (error) {
            console.error("[IProductRepository] deleteCategory error:", error);
            throw error;
        }
    }


    async viewAllWithDetails(): Promise<ProductAdminView[]> {
        console.log("[IAdminRepository] viewAllWithDetails called.");

        const {
            data,
            status,
            statusText,
            error
        } = await supabaseAdmin.schema('store').from('product_detail').select('*');

        console.log("[IAdminRepository] viewAllWithDetails result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] viewAllWithDetails error:", error);
            throw error;
        }

        if (!data || data.length === 0) {
            return [];
        }

        // Fetch all product_categories in one query for efficiency
        const productIds = [...new Set(data.map((p: any) => p.product_id))];
        const { data: allProductCategories } = await supabaseAdmin.schema('store')
            .from('product_categories')
            .select('product_id, category_id, categories:category_id(id, name_en, name_ar)')
            .in('product_id', productIds);

        // Create a map of product_id to categories array
        const categoriesMap: Record<number, any[]> = {};
        for (const pc of (allProductCategories || [])) {
            if (!categoriesMap[pc.product_id]) {
                categoriesMap[pc.product_id] = [];
            }
            if (pc.categories) {
                categoriesMap[pc.product_id].push(pc.categories);
            }
        }

        // Group: separate parent products (variant_id = null) and variants
        const parentRows = data.filter((r: any) => r.variant_id === null);
        const variantRows = data.filter((r: any) => r.variant_id !== null);

        // Map variants by product_id
        const variantsByProductId: Record<number, any[]> = {};
        for (const v of variantRows) {
            if (!variantsByProductId[v.product_id]) {
                variantsByProductId[v.product_id] = [];
            }
            variantsByProductId[v.product_id].push(v);
        }

        // Enrich variants with SKU / availability / multi-attribute values safely
        const allVariantIds = variantRows.map((v: any) => v.variant_id).filter(Boolean);
        const variantExtraMap: Record<number, any> = {};
        const variantAttrsMap: Record<number, any[]> = {};
        if (allVariantIds.length > 0) {
            try {
                const { data: extraVarRows } = await supabaseAdmin.schema('store')
                    .from('product_variants')
                    .select('*')
                    .in('id', allVariantIds);
                for (const ev of extraVarRows || []) {
                    variantExtraMap[ev.id] = ev;
                }
            } catch { /* ignore */ }

            try {
                const { data: pvavRows } = await supabaseAdmin.schema('store')
                    .from('product_variant_attribute_values')
                    .select('variant_id, attribute_id, attribute_value_id, variant_attributes(id, slug, name_en, name_ar, sort_order), variant_attribute_values(id, slug, value_en, value_ar)')
                    .in('variant_id', allVariantIds);
                for (const row of pvavRows || []) {
                    const attr = row.variant_attributes as any;
                    const val = row.variant_attribute_values as any;
                    if (!attr || !val) continue;
                    const list = variantAttrsMap[row.variant_id] || [];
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
                    variantAttrsMap[row.variant_id] = list;
                }
            } catch { /* ignore if migration not yet run */ }
        }

        // Build result: merge variants into parent products
        return parentRows.map((product: any) => {
            const variants = variantsByProductId[product.product_id] || [];
            const hasVariants = variants.length > 0;

            // If product has variants, sum variant stocks for the total
            const totalStock = hasVariants
                ? variants.reduce((sum: number, v: any) => {
                    const ev = variantExtraMap[v.variant_id];
                    if (ev && ev.is_available === false) return sum;
                    return sum + (v.stock || 0);
                }, 0)
                : product.stock;

            return {
                ...product,
                image: product.image_url || product.image || '',
                stock: totalStock,
                categories: categoriesMap[product.product_id] || [],
                category_ids: (categoriesMap[product.product_id] || []).map((c: any) => c.id),
                variants: variants.map((v: any) => {
                    const ev = variantExtraMap[v.variant_id];
                    return {
                        id: v.variant_id,
                        product_id: v.product_id,
                        name_en: v.name_en || '',
                        name_ar: v.name_ar || '',
                        price: v.price || 0,
                        stock: v.stock || 0,
                        discount: v.discount || 0,
                        description_en: v.description_en || '',
                        description_ar: v.description_ar || '',
                        type_en: ev?.type_en || v.type || '',
                        type_ar: ev?.type_ar || '',
                        sku: ev?.sku || null,
                        is_available: ev ? ev.is_available !== false : true,
                        is_visible: ev ? ev.is_visible !== false : (v.visible !== false),
                        show_in_listing: ev ? ev.show_in_listing !== false : true,
                        combination_key: ev?.combination_key || null,
                        attribute_values: variantAttrsMap[v.variant_id] || [],
                        image: v.image_url || v.image || '',
                        gallery: v.gallery || [],
                        slug: v.slug || '',
                        materials: []
                    };
                })
            };
        });
    }

    async getProductForEdit(slug: string): Promise<ProductAdminView | null> {
        console.log("[IAdminRepository] getProductForEdit called with slug:", slug);

        // 1. Try to find in products table first
        let productId: number | null = null;
        let { data: product, error: productError } = await supabaseAdmin.schema('store')
            .from('products')
            .select('*, categories(id, name_en, name_ar)')
            .eq('slug', slug)
            .maybeSingle();

        if (product) {
            productId = product.id;
        } else {
            // 2. If not found in products, search in product_variants and get parent product
            console.log("[IAdminRepository] Not found in products, searching in variants...");
            const { data: variant, error: variantError } = await supabaseAdmin.schema('store')
                .from('product_variants')
                .select('product_id')
                .eq('slug', slug)
                .maybeSingle();

            if (variant) {
                productId = variant.product_id;
                // Now fetch the parent product
                const { data: parentProduct, error: parentError } = await supabaseAdmin.schema('store')
                    .from('products')
                    .select('*, categories(id, name_en, name_ar)')
                    .eq('id', productId)
                    .single();

                if (parentError) {
                    console.error("[IAdminRepository] getProductForEdit parent product error:", parentError);
                    return null;
                }
                product = parentProduct;
            } else {
                console.error("[IAdminRepository] getProductForEdit: Product not found in products or variants");
                return null;
            }
        }

        // 2. Get variants for this product
        const { data: variants, error: variantsError } = await supabaseAdmin.schema('store')
            .from('product_variants')
            .select('*')
            .eq('product_id', product.id)
            .order('id', { ascending: true });

        if (variantsError) {
            console.error("[IAdminRepository] getProductForEdit variants error:", variantsError);
        }

        // 2b. Fetch multi-attribute metadata safely
        const { fetchProductVariantMetadata } = await import("@/lib/services/variantAttributeService");
        const { assignedAttributes, variantValuesMap } = await fetchProductVariantMetadata(
            supabaseAdmin,
            product.id,
            (variants || []).map((v: any) => v.id)
        );

        // 3. Get materials for main product (variant_id IS NULL)
        // Note: product_materials is in store schema, materials is in admin schema
        // We can't use Supabase's foreign key join across schemas, so we fetch separately
        const { data: productMaterialLinks, error: productMaterialsError } = await supabaseAdmin.schema('store')
            .from('product_materials')
            .select('*')
            .eq('product_id', product.id)
            .is('variant_id', null);

        if (productMaterialsError) {
            console.error("[IAdminRepository] getProductForEdit product materials error:", productMaterialsError);
        }

        // Fetch all material details from admin schema
        const materialIds = (productMaterialLinks || []).map((pm: any) => pm.material_id).filter(Boolean);
        let materialsMap: Record<number, any> = {};

        if (materialIds.length > 0) {
            const { data: materialsData } = await supabaseAdmin.schema('admin')
                .from('materials')
                .select('id, name, material_type, price_per_gram')
                .in('id', materialIds);

            materialsMap = (materialsData || []).reduce((acc: Record<number, any>, mat: any) => {
                acc[mat.id] = mat;
                return acc;
            }, {});
        }

        // 4. Get materials for each variant
        const variantsWithMaterials = await Promise.all((variants || []).map(async (variant: any) => {
            const { data: variantMaterialLinks } = await supabaseAdmin.schema('store')
                .from('product_materials')
                .select('*')
                .eq('variant_id', variant.id);

            // Fetch variant material details
            const variantMaterialIds = (variantMaterialLinks || []).map((pm: any) => pm.material_id).filter(Boolean);
            let variantMaterialsMap: Record<number, any> = {};

            if (variantMaterialIds.length > 0) {
                const { data: variantMaterialsData } = await supabaseAdmin.schema('admin')
                    .from('materials')
                    .select('id, name, material_type, price_per_gram')
                    .in('id', variantMaterialIds);

                variantMaterialsMap = (variantMaterialsData || []).reduce((acc: Record<number, any>, mat: any) => {
                    acc[mat.id] = mat;
                    return acc;
                }, {});
            }

            return {
                ...variant,
                materials: (variantMaterialLinks || []).map((pm: any) => ({
                    id: pm.id,
                    material_id: pm.material_id,
                    grams_used: pm.grams_used,
                    measurement_unit: pm.measurement_unit,
                    material_name: variantMaterialsMap[pm.material_id]?.name,
                    material_type: variantMaterialsMap[pm.material_id]?.material_type,
                    price: variantMaterialsMap[pm.material_id]?.price_per_gram
                }))
            };
        }));

        // 5. Fetch product categories from junction table
        const { data: productCategoriesData } = await supabaseAdmin.schema('store')
            .from('product_categories')
            .select('category_id')
            .eq('product_id', product.id);

        const categoryIds = (productCategoriesData || []).map((pc: any) => pc.category_id);

        // 6. Format the result to match ProductAdminView
        const result: ProductAdminView = {
            product_id: product.id,
            variant_id: null,
            name_en: product.name || '',
            name_ar: product.name_ar || '',
            description_en: product.description || '',
            description_ar: product.description_ar || '',
            price: product.price || 0,
            discount: product.discount || 0,
            image: product.image_url || '',
            category_ids: categoryIds,
            skin_type: product.skin_type || 'normal',
            slug: product.slug,
            stock: product.stock || 0,
            product_type: product.product_type || 'normal',
            highlight_en: product.highlight_en || '',
            highlight_ar: product.highlight_ar || '',
            faq_en: product.faq_en || {},
            faq_ar: product.faq_ar || {},
            gallery: product.gallery || [],
            variant_attributes: assignedAttributes,
            variants: variantsWithMaterials.map((v: any) => ({
                id: v.id,
                product_id: product.id,
                name_en: v.name_en || '',
                name_ar: v.name_ar || '',
                price: v.price || 0,
                stock: v.stock || 0,
                discount: v.discount || 0,
                description_en: v.description_en || '',
                description_ar: v.description_ar || '',
                type_en: v.type_en || '',
                type_ar: v.type_ar || '',
                sku: v.sku || null,
                is_available: v.is_available !== false,
                is_visible: v.is_visible !== false,
                show_in_listing: v.show_in_listing !== false,
                combination_key: v.combination_key || null,
                attribute_values: variantValuesMap[v.id] || [],
                image: v.image || '',
                gallery: v.gallery || [],
                slug: v.slug || '',
                materials: v.materials || []
            })),
            materials: (productMaterialLinks || []).map((pm: any) => ({
                id: pm.id,
                material_id: pm.material_id,
                grams_used: pm.grams_used,
                measurement_unit: pm.measurement_unit,
                material_name: materialsMap[pm.material_id]?.name,
                material_type: materialsMap[pm.material_id]?.material_type,
                price: materialsMap[pm.material_id]?.price_per_gram
            })),
            visible: product.is_visible ?? true
        };

        console.log("[IAdminRepository] getProductForEdit result:", result);
        return result;
    }

    async uploadImage(file: File): Promise<string> {
        console.log("[IProductRepository] uploadImage called with file:", file.name)
        const fileExt = file.name.split(".").pop();
        const fileName = `products/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;

        const { data, error } = await supabaseAdmin.storage
            .from("nature-hug")
            .upload(fileName, file, { contentType: file.type });

        console.log("[IProductRepository] uploadImage result:", { data });
        if (error) {
            console.error("[IProductRepository] uploadImage error:", error);
            throw error;
        }
        if (data == null) {
            console.error('[IProductRepository] no data returned from upload');
            return '';
        }
        const { data: urlData } = supabaseAdmin.storage
            .from("nature-hug")
            .getPublicUrl((data as any).path);

        console.log("[IProductRepository] getPublicUrl result:", { urlData });
        if (!urlData || !urlData.publicUrl) {
            const err = new Error('Failed to get public URL from storage');
            console.error('[IProductRepository] getPublicUrl error:', err);
            throw err;
        }

        console.log("[IProductRepository] Image uploaded successfully, URL:", urlData?.publicUrl);
        return urlData?.publicUrl || '';

    }

    async updateOrder(order: Partial<OrderDetailsView>) {
        console.log("[IAdminRepository] updateOrder called with order:", order);

        // 1. Fetch existing order to get FKs
        const { data: existingOrder, error: fetchError } = await supabaseAdmin.schema('store')
            .from('orders')
            .select('customer_id, shipping_address_id')
            .eq('id', order.order_id)
            .single();

        if (fetchError || !existingOrder) {
            console.error("[IAdminRepository] updateOrder failed to fetch existing order:", fetchError);
            throw fetchError || new Error("Order not found");
        }

        // 2. Update Customer Details (if provided)
        if (existingOrder.customer_id && (order.customer_name !== undefined || order.customer_email !== undefined)) {
            const customerUpdate: any = {};
            if (order.customer_name !== undefined) customerUpdate.name = order.customer_name;
            // Only update email if it's not empty to avoid duplicate key error
            if (order.customer_email !== undefined && order.customer_email.trim() !== '') {
                customerUpdate.email = order.customer_email;
            }

            if (Object.keys(customerUpdate).length > 0) {
                const { error: customerError } = await supabaseAdmin.schema('store')
                    .from('customers')
                    .update(customerUpdate)
                    .eq('id', existingOrder.customer_id);

                if (customerError) {
                    console.error("[IAdminRepository] updateOrder customer update error:", customerError);
                    // Decide if this should be fatal. Typically yes for data integrity.
                    throw customerError;
                }
            }
        }

        // 3. Update Shipping Address (if provided)
        if (existingOrder.shipping_address_id && order.shipping_street_address !== undefined) {
            const { error: addressError } = await supabaseAdmin.schema('store')
                .from('customer_addresses')
                .update({ address: order.shipping_street_address })
                .eq('id', existingOrder.shipping_address_id);

            if (addressError) {
                console.error("[IAdminRepository] updateOrder address update error:", addressError);
                throw addressError;
            }
        }

        // 4. Update Order Table (Status, Totals, Payments ONLY)
        const updateData: any = {};

        // Status updates
        if (order.order_status !== undefined) updateData.status = order.order_status;
        if (order.shipment_id) updateData.shipment_id = order.shipment_id;
        if (order.awb) updateData.awb = order.awb;

        // NOTE: guest_name, guest_email, guest_address REMOVED because columns don't exist.
        // We updated the linked customer/address records above instead.

        // Price updates (map view fields to actual table columns)
        if (order.subtotal !== undefined) updateData.subtotal = order.subtotal;
        if (order.shipping_total !== undefined) updateData.shipping_total = order.shipping_total;
        if (order.discount_total !== undefined) updateData.discount_total = order.discount_total;
        if (order.final_order_total !== undefined) updateData.grand_total = order.final_order_total;

        // Payment info
        if (order.payment_method !== undefined) updateData.payment_method = order.payment_method;
        if (order.payment_status !== undefined) updateData.payment_status = order.payment_status;

        // Order notes
        if ((order as any).note !== undefined) updateData.note = (order as any).note;

        // Applied promo codes (JSONB) - used when removing/modifying promo codes on an order
        if ((order as any).applied_promo_codes !== undefined) updateData.applied_promo_codes = (order as any).applied_promo_codes;
        if ((order as any).promo_code_id !== undefined) updateData.promo_code_id = (order as any).promo_code_id;

        if (Object.keys(updateData).length > 0) {
            console.log("[IAdminRepository] updateOrder - Final updateData before call:", JSON.stringify(updateData, null, 2));
            const {
                data,
                status,
                statusText,
                error,
            } = await supabaseAdmin.schema('store').from('orders').update(updateData).eq('id', order.order_id);
            console.log("[IAdminRepository] updateOrder result:", { data, status, statusText });
            if (error) {
                console.error("[IAdminRepository] updateOrder error:", error);
                throw error;
            }

            // Note: Packaging deduction is now handled via the Order Packing page (/admin/orders/packing)
        }

        // Update phone numbers if provided
        if (order.phone_numbers && order.phone_numbers.length > 0) {
            // Delete existing phone numbers
            await supabaseAdmin.schema('store').from('order_phone_numbers').delete().eq('order_id', order.order_id);

            // Insert new phone numbers
            const phoneRecords = order.phone_numbers.map(phone => ({
                order_id: order.order_id,
                phone_number: phone
            }));
            const { error: phoneError } = await supabaseAdmin.schema('store')
                .from('order_phone_numbers')
                .insert(phoneRecords);

            if (phoneError) {
                console.error("[IAdminRepository] updateOrder phone numbers error:", phoneError);
            }
        }

        // Update order items if provided
        if ((order as any).items && Array.isArray((order as any).items)) {
            const items = (order as any).items as Array<{
                id?: number;
                quantity: number;
                unit_price: number;
                product_id?: number | null;
                variant_id?: number | null;
                isNew?: boolean;
            }>;

            for (const item of items) {
                if (item.isNew && item.product_id) {
                    // INSERT new item
                    console.log("[IAdminRepository] Inserting new order item:", item);

                    // First, get the product name for item_name
                    let itemName = "Product";
                    const { data: productData } = await supabaseAdmin.schema('store')
                        .from('products')
                        .select('name_en')
                        .eq('id', item.product_id)
                        .single();

                    if (productData) {
                        itemName = productData.name_en;
                    }

                    // If there's a variant, get its name too
                    if (item.variant_id) {
                        const { data: variantData } = await supabaseAdmin.schema('store')
                            .from('product_variants')
                            .select('name_en')
                            .eq('id', item.variant_id)
                            .single();

                        if (variantData) {
                            itemName = `${itemName} - ${variantData.name_en}`;
                        }
                    }

                    const { error: insertError } = await supabaseAdmin.schema('store')
                        .from('order_items')
                        .insert({
                            order_id: order.order_id,
                            product_id: item.product_id,
                            variant_id: item.variant_id || null,
                            quantity: item.quantity,
                            unit_price: item.unit_price,
                            discount: 0
                        });

                    if (insertError) {
                        console.error("[IAdminRepository] updateOrder item insert error:", insertError);
                        throw insertError;
                    }
                    console.log("[IAdminRepository] New order item inserted successfully");
                } else if (item.id) {
                    // UPDATE existing item
                    console.log("[IAdminRepository] Updating order item:", item.id, "quantity:", item.quantity, "price:", item.unit_price);

                    const { error: itemError } = await supabaseAdmin.schema('store')
                        .from('order_items')
                        .update({
                            quantity: item.quantity,
                            unit_price: item.unit_price
                        })
                        .eq('id', item.id);

                    if (itemError) {
                        console.error("[IAdminRepository] updateOrder item update error:", itemError);
                        throw itemError;
                    }
                    console.log("[IAdminRepository] Order item", item.id, "updated successfully");
                }
            }
        }

        // Delete removed items if provided
        const removedItemIds = (order as any).removed_item_ids as number[] | undefined;
        if (removedItemIds && removedItemIds.length > 0) {
            console.log("[IAdminRepository] Deleting removed order items:", removedItemIds);

            const { error: deleteError } = await supabaseAdmin.schema('store')
                .from('order_items')
                .delete()
                .in('id', removedItemIds);

            if (deleteError) {
                console.error("[IAdminRepository] updateOrder item delete error:", deleteError);
                throw deleteError;
            }
            console.log("[IAdminRepository] Removed order items deleted successfully");
        }

        console.log("[IAdminRepository] Order update completed successfully");
    }

    async deleteOrder(orderId: number): Promise<void> {
        console.log("[IAdminRepository] deleteOrder called with orderId:", orderId);

        // Restore stock before deleting order
        const { restoreOrderStock, restorePackagingForOrder } = await import("@/lib/services/stockService");
        await restoreOrderStock(orderId);
        await restorePackagingForOrder(orderId);

        // First delete order items
        const { error: itemsError } = await supabaseAdmin.schema('store')
            .from('order_items')
            .delete()
            .eq('order_id', orderId);

        if (itemsError) {
            console.error("[IAdminRepository] deleteOrder items error:", itemsError);
            throw itemsError;
        }

        // Delete phone numbers
        const { error: phonesError } = await supabaseAdmin.schema('store')
            .from('order_phone_numbers')
            .delete()
            .eq('order_id', orderId);

        if (phonesError) {
            console.error("[IAdminRepository] deleteOrder phones error:", phonesError);
            // Don't throw, table might not exist or have FK constraint
        }

        // Finally delete the order
        const { error } = await supabaseAdmin.schema('store')
            .from('orders')
            .delete()
            .eq('id', orderId);

        if (error) {
            console.error("[IAdminRepository] deleteOrder error:", error);
            throw error;
        }

        console.log("[IAdminRepository] deleteOrder completed successfully");
    }
    async getAllImages(): Promise<{ image: any, url: string }[]> {
        console.log("[IAdminRepository] getAllImages called.");

        const { data, error } = await supabaseAdmin.storage.from('nature-hug').list('products', { sortBy: { column: 'created_at', order: 'desc' } });

        console.log("[IAdminRepository] getAllImages result:", { data });
        if (error) {
            console.error("[IAdminRepository] getAllImages error:", error);
            throw error;
        }

        const images: { image: any, url: string }[] = [];
        if (data && Array.isArray(data)) {
            for (const item of data) {
                const { data: urlData } = supabaseAdmin.storage.from('nature-hug').getPublicUrl('products/' + item.name);
                if (urlData?.publicUrl) {
                    images.push({ image: item, url: urlData.publicUrl });
                }
            }
        }

        return images;
    }
    async deleteImage(imageName: string): Promise<void> {
        console.log("[IAdminRepository] deleteImage called with imageName:", imageName);

        const { data, error } = await supabaseAdmin.storage.from('nature-hug').remove(['products/' + imageName]);

        console.log("[IAdminRepository] deleteImage result:", { data });
        if (error) {
            console.error("[IAdminRepository] deleteImage error:", error);
            throw error;
        }
    }
    async seeAllReviews(): Promise<ReviewAdminView[]> {
        console.log("[IAdminRepository] seeAllReviews called.");

        const { data, error, status, statusText } = await supabaseAdmin.schema('admin')
            .rpc("select_from_view", { view_name: 'all_reviews' })

        console.log("[IAdminRepository] seeAllReviews result:", { data, status, statusText });
        if (error) {
            console.error("[IAdminRepository] seeAllReviews error:", error);
            throw error;
        }

        return (data || []).map((r: any) => ({
            ...r,
            status: r.status || 'approved'
        }));
    }

    async updateReviewStatus(reviewId: number, status: 'approved' | 'rejected' | 'pending'): Promise<void> {
        console.log(`[IAdminRepository] updateReviewStatus called for review ${reviewId} with status ${status}`);
        const { error } = await supabaseAdmin.schema('store')
            .from('reviews')
            .update({ status })
            .eq('id', reviewId);

        if (error) {
            if (error.code === 'PGRST204' || error.message?.includes("'status' column")) {
                console.warn("[IAdminRepository] Cannot update review status because 'status' column is missing in store.reviews");
                return;
            }
            console.error("[IAdminRepository] updateReviewStatus error:", error);
            throw error;
        }
    }

    async createReview(review: { product_id: number; customer_name: string; rating: number; comment?: string; status: string }): Promise<void> {
        console.log("[IAdminRepository] createReview called with:", review);

        let customerId: number | null = null;
        const inputName = review.customer_name?.trim();
        const trimmedName = (!inputName || inputName.toLowerCase() === 'admin') ? 'عميل' : inputName;

        const { data: existingCust } = await supabaseAdmin.schema('store')
            .from('customers')
            .select('id')
            .eq('name', trimmedName)
            .maybeSingle();

        if (existingCust) {
            customerId = existingCust.id;
        } else {
            const { data: newCust } = await supabaseAdmin.schema('store')
                .from('customers')
                .insert({ name: trimmedName })
                .select('id')
                .single();
            if (newCust) {
                customerId = newCust.id;
            }
        }

        const payload: any = {
            product_id: review.product_id,
            customer_id: customerId,
            rating: review.rating,
            comment: review.comment || null,
            status: review.status,
            created_at: new Date().toISOString(),
        };

        let { error } = await supabaseAdmin.schema('store')
            .from('reviews')
            .insert(payload);

        if (error && (error.code === 'PGRST204' || error.message?.includes("'status' column"))) {
            console.warn("[IAdminRepository] 'status' column missing in store.reviews, retrying insert without status...");
            delete payload.status;
            const fallback = await supabaseAdmin.schema('store')
                .from('reviews')
                .insert(payload);
            error = fallback.error;
        }

        if (error) {
            console.error("[IAdminRepository] createReview error:", error);
            throw error;
        }
    }

    async deleteReview(reviewId: number): Promise<void> {
        console.log(`[IAdminRepository] deleteReview called for review ${reviewId}`);
        const { error } = await supabaseAdmin.schema('store')
            .from('reviews')
            .delete()
            .eq('id', reviewId);

        if (error) {
            console.error("[IAdminRepository] deleteReview error:", error);
            throw error;
        }
    }

    async addMaterialStock(material: Material, amount: number): Promise<void> {
        console.log(`[IAdminRepository] addMaterialStock called for id: ${material.id}, amount: ${amount}`);

        // 2. Update stock
        const newStock = (material.stock_grams || 0) + amount;
        const { error: updateError } = await supabaseAdmin.schema('admin')
            .from("materials")
            .update({ stock_grams: newStock })
            .eq('id', material.id);

        if (updateError) {
            console.error("[IAdminRepository] addMaterialStock update error:", updateError);
            throw updateError;
        }
    }

    async addProductStock(product: ProductAdminView, quantity: number): Promise<void> {
        console.log(`[IAdminRepository] addProductStock called for productId: ${product.product_id}, variantId: ${product.variant_id}, quantity: ${quantity}`);

        // 1. Fetch materials from database (don't rely on product.materials which may be empty)
        // Note: .is() only works with null/true/false, use .eq() for numeric values
        let query = supabaseAdmin.schema('store')
            .from('product_materials')
            .select('material_id, grams_used, measurement_unit')
            .eq('product_id', product.product_id);

        // Apply variant filter correctly
        if (product.variant_id !== null && product.variant_id !== undefined) {
            query = query.eq('variant_id', product.variant_id);
        } else {
            query = query.is('variant_id', null);
        }

        const { data: productMaterialLinks, error: pmError } = await query;

        if (pmError) {
            console.error("[IAdminRepository] addProductStock fetch materials error:", pmError);
            throw pmError;
        }

        console.log("[IAdminRepository] Product materials fetched:", productMaterialLinks);

        // 2. Calculate materials needed
        const materialsNeeded = (productMaterialLinks || [])
            .filter((pm: any) => pm.material_id && pm.grams_used)
            .map((pm: any) => ({
                material_id: pm.material_id,
                amount: (pm.grams_used || 0) * quantity
            }));

        console.log("[IAdminRepository] Materials needed:", materialsNeeded);

        if (materialsNeeded.length === 0) {
            // No materials linked to this product, just update stock
            console.log("[IAdminRepository] No materials linked, updating stock directly.");
        } else {
            // 3. Check Material Availability
            const materialIds = materialsNeeded.map(m => m.material_id);
            const { data: currentMaterials, error: matError } = await supabaseAdmin.schema('admin')
                .from("materials")
                .select('id, stock_grams, name')
                .in('id', materialIds);

            if (matError) throw matError;

            // Check if all materials have sufficient stock
            const insufficientMaterials: string[] = [];
            for (const need of materialsNeeded) {
                const mat = currentMaterials?.find(m => m.id === need.material_id);
                if (!mat) {
                    throw new Error(`Material ID ${need.material_id} not found`);
                }
                if ((mat.stock_grams || 0) < need.amount) {
                    insufficientMaterials.push(`${mat.name}: Required ${need.amount}g, Available ${mat.stock_grams || 0}g`);
                }
            }

            // If any material is insufficient, throw error and don't proceed
            if (insufficientMaterials.length > 0) {
                throw new Error(`Insufficient material stock:\n${insufficientMaterials.join('\n')}`);
            }

            console.log("[IAdminRepository] Material availability checked successfully.");

            // 4. Deduct Materials
            console.log("[IAdminRepository] Deducting materials...");
            for (const need of materialsNeeded) {
                const mat = currentMaterials?.find(m => m.id === need.material_id)!;
                const newStock = (mat.stock_grams || 0) - need.amount;
                console.log(`[IAdminRepository] Deducting ${need.amount}g from ${mat.name}, new stock: ${newStock}g`);

                const { error: deductError } = await supabaseAdmin.schema('admin')
                    .from("materials")
                    .update({ stock_grams: newStock })
                    .eq('id', mat.id);

                if (deductError) throw deductError;
            }
            console.log("[IAdminRepository] Materials deducted successfully.");
        }

        // 5. Update Product/Variant Stock
        if (product.variant_id) {
            const { error: updateError } = await supabaseAdmin.schema('store')
                .from('product_variants')
                .update({ stock: (product.stock || 0) + quantity })
                .eq('id', product.variant_id);
            if (updateError) throw updateError;
        } else {
            const { error: updateError } = await supabaseAdmin.schema('store')
                .from('products')
                .update({ stock: (product.stock || 0) + quantity })
                .eq('id', product.product_id);
            if (updateError) throw updateError;
        }
        console.log("[IAdminRepository] Product/Variant stock updated successfully.");
    }
    async getAllPromoCodes(): Promise<PromoCode[]> {
        console.log("[IAdminRepository] getAllPromoCodes called.");
        const { data, error } = await supabaseAdmin.schema('store')
            .from('promo_codes')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error("[IAdminRepository] getAllPromoCodes error:", error);
            throw error;
        }
        return data || [];
    }

    async createPromoCode(promoCode: Partial<PromoCode>): Promise<void> {
        console.log("[IAdminRepository] createPromoCode called with:", promoCode);
        const { error } = await supabaseAdmin.schema('store')
            .from('promo_codes')
            .insert(promoCode);

        if (error) {
            console.error("[IAdminRepository] createPromoCode error:", error);
            throw error;
        }
    }

    async deletePromoCode(id: number): Promise<void> {
        console.log("[IAdminRepository] deletePromoCode called with id:", id);
        const { error } = await supabaseAdmin.schema('store')
            .from('promo_codes')
            .delete()
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] deletePromoCode error:", error);
            throw error;
        }
    }

    async updatePromoCode(promoCode: Partial<PromoCode>): Promise<void> {
        console.log("[IAdminRepository] updatePromoCode called with:", promoCode);
        const { id, ...updates } = promoCode;
        if (!id) throw new Error("Promo code ID is required for update");

        const { error } = await supabaseAdmin.schema('store')
            .from('promo_codes')
            .update(updates)
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] updatePromoCode error:", error);
            throw error;
        }
    }

    async getAllGovernorates(): Promise<Governorate[]> {
        console.log("[IAdminRepository] getAllGovernorates called.");
        const { data, error } = await supabaseAdmin.schema('store')
            .from('shipping_governorates')
            .select('*')
            .order('name_en', { ascending: true });

        if (error) {
            console.error("[IAdminRepository] getAllGovernorates error:", error);
            throw error;
        }
        return data || [];
    }

    async updateGovernorateFees(slug: string, fees: number): Promise<void> {
        console.log(`[IAdminRepository] updateGovernorateFees called for slug: ${slug}, fees: ${fees}`);
        const { error } = await supabaseAdmin.schema('store')
            .from('shipping_governorates')
            .update({ fees })
            .eq('slug', slug);

        if (error) {
            console.error("[IAdminRepository] updateGovernorateFees error:", error);
            throw error;
        }
    }

    async toggleProductVisibility(id: number, isVariant: boolean, visible: boolean): Promise<void> {
        console.log(`[IAdminRepository] toggleProductVisibility called for id: ${id}, isVariant: ${isVariant}, is_visible: ${visible}`);
        const table = isVariant ? 'product_variants' : 'products';
        const { error } = await supabaseAdmin.schema('store')
            .from(table)
            .update({ is_visible: visible })
            .eq('id', id);

        if (error) {
            console.error(`[IAdminRepository] toggleProductVisibility error (table: ${table}):`, error);
            throw error;
        }
    }

    // ============================================
    // REPORTS METHODS
    // ============================================

    async getAccountsReport(startDate: string, endDate: string): Promise<AccountReportView[]> {
        console.log(`[IAdminRepository] getAccountsReport called for period: ${startDate} to ${endDate}`);

        const { data, error } = await supabaseAdmin.schema('admin')
            .rpc("get_accounts_performance_report", {
                start_date: startDate,
                end_date: endDate
            });

        if (error) {
            console.error("[IAdminRepository] getAccountsReport error:", error);
            throw error;
        }
        return data || [];
    }

    async getProductSalesReport(startDate: string, endDate: string): Promise<ProductSalesReport[]> {
        console.log(`[IAdminRepository] getProductSalesReport called for period: ${startDate} to ${endDate}`);

        const { data, error } = await supabaseAdmin.schema('admin')
            .rpc("get_product_sales_report", {
                start_date: startDate,
                end_date: endDate
            });

        if (error) {
            console.error("[IAdminRepository] getProductSalesReport error:", error);
            throw error;
        }
        return data || [];
    }

    async getReportSummary(startDate: string, endDate: string): Promise<ReportSummary> {
        console.log(`[IAdminRepository] getReportSummary called for period: ${startDate} to ${endDate}`);

        const { data, error } = await supabaseAdmin.schema('admin')
            .rpc("get_report_summary", {
                start_date: startDate,
                end_date: endDate
            });

        if (error) {
            console.error("[IAdminRepository] getReportSummary error:", error);
            throw error;
        }
        return data || {
            total_orders: 0,
            total_revenue: 0,
            average_order_value: 0,
            period_start: new Date(startDate),
            period_end: new Date(endDate)
        };
    }

    async getInventoryData(): Promise<{ product_id: number; variant_id: number | null; name: string; variant_name: string | null; stock: number; price: number; }[]> {
        console.log("[IAdminRepository] getInventoryData called.");

        const items: { product_id: number; variant_id: number | null; name: string; variant_name: string | null; stock: number; price: number; }[] = [];

        // Get all products
        const { data: products, error: productsError } = await supabaseAdmin.schema('store')
            .from('products')
            .select('id, name_en, stock, price');

        if (productsError) {
            console.error("[IAdminRepository] getInventoryData products error:", productsError);
            throw productsError;
        }

        // Get all variants
        const { data: variants, error: variantsError } = await supabaseAdmin.schema('store')
            .from('product_variants')
            .select('id, product_id, name_en, stock, price');

        if (variantsError) {
            console.error("[IAdminRepository] getInventoryData variants error:", variantsError);
            throw variantsError;
        }

        // Create a set of product IDs that have variants
        const productIdsWithVariants = new Set((variants || []).map((v: any) => v.product_id));

        // Add products without variants
        for (const product of (products || [])) {
            if (!productIdsWithVariants.has(product.id)) {
                items.push({
                    product_id: product.id,
                    variant_id: null,
                    name: product.name_en,
                    variant_name: null,
                    stock: product.stock || 0,
                    price: product.price || 0
                });
            }
        }

        // Create a map of product names
        const productNameMap = new Map((products || []).map((p: any) => [p.id, p.name_en]));

        // Add variants
        for (const variant of (variants || [])) {
            items.push({
                product_id: variant.product_id,
                variant_id: variant.id,
                name: productNameMap.get(variant.product_id) || 'Unknown',
                variant_name: variant.name_en,
                stock: variant.stock || 0,
                price: variant.price || 0
            });
        }

        console.log("[IAdminRepository] getInventoryData result:", items.length, "items");
        return items;
    }

    // ============================================
    // BAZAAR METHODS
    // ============================================

    async getAllBazaars(): Promise<Bazaar[]> {
        console.log("[IAdminRepository] getAllBazaars called.");
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bazaars')
            .select('*')
            .order('start_date', { ascending: false });

        if (error) {
            console.error("[IAdminRepository] getAllBazaars error:", error);
            throw error;
        }
        return data || [];
    }

    async getBazaarById(id: number): Promise<Bazaar | null> {
        console.log(`[IAdminRepository] getBazaarById called for id: ${id}`);
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bazaars')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (error) {
            console.error("[IAdminRepository] getBazaarById error:", error);
            throw error;
        }
        return data;
    }

    async createBazaar(bazaar: Partial<Bazaar>): Promise<number> {
        console.log("[IAdminRepository] createBazaar called with:", bazaar);
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bazaars')
            .insert(bazaar)
            .select('id')
            .single();

        if (error) {
            console.error("[IAdminRepository] createBazaar error:", error);
            throw error;
        }
        return data.id;
    }

    async updateBazaar(bazaar: Partial<Bazaar>): Promise<void> {
        console.log("[IAdminRepository] updateBazaar called with:", bazaar);
        const { id, ...updateData } = bazaar;
        if (!id) throw new Error("Bazaar ID is required for update");

        const { error } = await supabaseAdmin.schema('store')
            .from('bazaars')
            .update(updateData)
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] updateBazaar error:", error);
            throw error;
        }
    }

    async deleteBazaar(id: number): Promise<void> {
        console.log("[IAdminRepository] deleteBazaar called with id:", id);
        const { error } = await supabaseAdmin.schema('store')
            .from('bazaars')
            .delete()
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] deleteBazaar error:", error);
            throw error;
        }
    }

    async getBazaarOrders(bazaarId: number): Promise<any[]> {
        console.log(`[IAdminRepository] getBazaarOrders called for bazaarId: ${bazaarId}`);
        const { data: orders, error } = await supabaseAdmin.schema('store')
            .from('orders')
            .select('*')
            .eq('bazaar_id', bazaarId)
            .order('created_at', { ascending: false });

        if (error) {
            console.error("[IAdminRepository] getBazaarOrders error:", error);
            throw error;
        }

        if (!orders || orders.length === 0) return [];

        // Get customer names
        const customerIds = [...new Set(orders.map(o => o.customer_id).filter(Boolean))];
        let customerNameMap: Record<number, string> = {};
        if (customerIds.length > 0) {
            const { data: customers } = await supabaseAdmin.schema('store')
                .from('customers')
                .select('id, name')
                .in('id', customerIds);
            customerNameMap = (customers || []).reduce((acc: Record<number, string>, c: any) => {
                acc[c.id] = c.name || 'Guest';
                return acc;
            }, {});
        }

        // Get creator/staff names
        const creatorIds = [...new Set(orders.map(o => o.created_by_customer_id).filter(Boolean))];
        let creatorNameMap: Record<number, string> = {};
        if (creatorIds.length > 0) {
            const { data: creators } = await supabaseAdmin.schema('store')
                .from('customers')
                .select('id, name')
                .in('id', creatorIds);
            creatorNameMap = (creators || []).reduce((acc: Record<number, string>, c: any) => {
                acc[c.id] = c.name || 'Staff';
                return acc;
            }, {});
        }

        // Get order items
        const orderIds = orders.map(o => o.id);
        const { data: items } = await supabaseAdmin.schema('store')
            .from('order_items')
            .select('order_id, product_id, variant_id, quantity, unit_price')
            .in('order_id', orderIds);

        const itemsByOrder: Record<number, any[]> = {};
        for (const item of (items || [])) {
            if (!itemsByOrder[item.order_id]) itemsByOrder[item.order_id] = [];
            itemsByOrder[item.order_id].push(item);
        }

        return orders.map(order => ({
            order_id: order.id,
            customer_name: order.guest_name || customerNameMap[order.customer_id] || 'Guest',
            grand_total: order.grand_total,
            subtotal: order.subtotal,
            discount_total: order.discount_total,
            payment_method: order.payment_method,
            payment_status: order.payment_status,
            status: order.status,
            note: order.note,
            created_at: order.created_at,
            created_by_customer_id: order.created_by_customer_id,
            created_by_user_name: creatorNameMap[order.created_by_customer_id] || null,
            item_count: (itemsByOrder[order.id] || []).reduce((sum: number, i: any) => sum + i.quantity, 0),
        }));
    }

    async getBazaarReport(bazaarId: number, creatorCustomerId?: number): Promise<{
        totalSales: number;
        orderCount: number;
        customerCount: number;
        allProducts: { name: string; product_id: number; variant_id: number | null; quantity: number; revenue: number; cost: number; remaining_stock: number }[];
        topStaff: { name: string; orderCount: number; totalSales: number }[];
        paymentBreakdown: { method: string; count: number; total: number }[];
        financialSummary: {
            grossRevenue: number;
            totalProductCost: number;
            totalExpenses: number;
            netProfit: number;
            profitMargin: number;
            expenses: BazaarExpense[];
        };
    }> {
        console.log(`[IAdminRepository] getBazaarReport called for bazaarId: ${bazaarId}${creatorCustomerId ? `, creatorId: ${creatorCustomerId}` : ''}`);

        // 1. Fetch bazaar expenses
        const { data: expenses } = await supabaseAdmin.schema('store')
            .from('bazaar_expenses')
            .select('*')
            .eq('bazaar_id', bazaarId)
            .order('created_at', { ascending: true });
        const bazaarExpenses: BazaarExpense[] = (expenses || []) as BazaarExpense[];
        const totalExpenses = bazaarExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

        // 2. Get bazaar orders — exclude cancelled, refunded, returned
        let ordersQuery = supabaseAdmin.schema('store')
            .from('orders')
            .select('id, grand_total, payment_method, created_by_customer_id, customer_id, status')
            .eq('bazaar_id', bazaarId)
            .not('status', 'in', '(cancelled,refunded,returned)');

        if (creatorCustomerId) {
            ordersQuery = ordersQuery.eq('created_by_customer_id', creatorCustomerId);
        }

        const { data: orders, error: ordersError } = await ordersQuery;

        if (ordersError) {
            console.error("[IAdminRepository] getBazaarReport orders error:", ordersError);
            throw ordersError;
        }

        // 3. Fetch ALL products and variants from the store (for zero-sales inclusion)
        const { data: allStoreProducts } = await supabaseAdmin.schema('store')
            .from('products')
            .select('id, name, stock');

        const { data: allStoreVariants } = await supabaseAdmin.schema('store')
            .from('product_variants')
            .select('id, product_id, name_en, stock');

        // Build a master product map: key = "productId-variantId"
        const masterProductMap: Record<string, { name: string; product_id: number; variant_id: number | null; remaining_stock: number }> = {};
        for (const p of (allStoreProducts || [])) {
            // Check if this product has variants
            const variants = (allStoreVariants || []).filter(v => v.product_id === p.id);
            if (variants.length > 0) {
                // Add each variant as a separate entry
                for (const v of variants) {
                    const key = `${p.id}-${v.id}`;
                    masterProductMap[key] = {
                        name: `${p.name} - ${v.name_en}`,
                        product_id: p.id,
                        variant_id: v.id,
                        remaining_stock: v.stock || 0,
                    };
                }
            } else {
                // No variants — add the product itself
                const key = `${p.id}-0`;
                masterProductMap[key] = {
                    name: p.name,
                    product_id: p.id,
                    variant_id: null,
                    remaining_stock: p.stock || 0,
                };
            }
        }

        // 4. If no orders, return empty report with all products at zero sales
        if (!orders || orders.length === 0) {
            const allProducts = Object.values(masterProductMap).map(p => ({
                ...p, quantity: 0, revenue: 0, cost: 0,
            }));
            return {
                totalSales: 0, orderCount: 0, customerCount: 0,
                allProducts,
                topStaff: [], paymentBreakdown: [],
                financialSummary: {
                    grossRevenue: 0,
                    totalProductCost: 0,
                    totalExpenses,
                    netProfit: -totalExpenses,
                    profitMargin: 0,
                    expenses: bazaarExpenses,
                },
            };
        }

        const orderIds = orders.map(o => o.id);

        // 5. Get order items
        const { data: items, error: itemsError } = await supabaseAdmin.schema('store')
            .from('order_items')
            .select('order_id, product_id, variant_id, quantity, unit_price')
            .in('order_id', orderIds);

        if (itemsError) {
            console.error("[IAdminRepository] getBazaarReport items error:", itemsError);
            throw itemsError;
        }

        // 6. Compute per-product unit cost from materials
        //    product_materials: { product_id, variant_id, material_id, grams_used }
        //    materials: { id, price_per_gram }
        const soldProductIds = [...new Set((items || []).map(i => i.product_id).filter(Boolean))];
        const soldVariantIds = [...new Set((items || []).map(i => i.variant_id).filter(Boolean))];

        // Fetch product_materials for sold products
        let productMaterialLinks: any[] = [];
        if (soldProductIds.length > 0) {
            const { data: pmLinks } = await supabaseAdmin.schema('store')
                .from('product_materials')
                .select('product_id, variant_id, material_id, grams_used')
                .in('product_id', soldProductIds);
            productMaterialLinks = pmLinks || [];
        }

        // Fetch material prices
        const materialIds = [...new Set(productMaterialLinks.map(pm => pm.material_id).filter(Boolean))];
        let materialPriceMap: Record<number, number> = {};
        if (materialIds.length > 0) {
            const { data: materialsData } = await supabaseAdmin.schema('admin')
                .from('materials')
                .select('id, price_per_gram')
                .in('id', materialIds);
            materialPriceMap = (materialsData || []).reduce((acc: Record<number, number>, m: any) => {
                acc[m.id] = Number(m.price_per_gram) || 0;
                return acc;
            }, {});
        }

        // Build unit cost map: key = "productId-variantId" => cost per unit
        const unitCostMap: Record<string, number> = {};
        for (const pm of productMaterialLinks) {
            const key = `${pm.product_id}-${pm.variant_id || 0}`;
            const materialPrice = materialPriceMap[pm.material_id] || 0;
            const gramsUsed = Number(pm.grams_used) || 0;
            unitCostMap[key] = (unitCostMap[key] || 0) + (materialPrice * gramsUsed);
        }

        // 7. Aggregate sold items — merge into master map
        const soldAgg: Record<string, { quantity: number; revenue: number; cost: number }> = {};
        for (const item of (items || [])) {
            const key = `${item.product_id}-${item.variant_id || 0}`;
            if (!soldAgg[key]) soldAgg[key] = { quantity: 0, revenue: 0, cost: 0 };
            soldAgg[key].quantity += item.quantity;
            soldAgg[key].revenue += item.quantity * item.unit_price;
            const unitCost = unitCostMap[key] || 0;
            soldAgg[key].cost += unitCost * item.quantity;
        }

        // 8. Build allProducts: merge master product map with sold aggregation
        // First add all products from master map
        const allProductsMap: Record<string, { name: string; product_id: number; variant_id: number | null; quantity: number; revenue: number; cost: number; remaining_stock: number }> = {};

        for (const [key, product] of Object.entries(masterProductMap)) {
            const sold = soldAgg[key] || { quantity: 0, revenue: 0, cost: 0 };
            allProductsMap[key] = {
                ...product,
                quantity: sold.quantity,
                revenue: sold.revenue,
                cost: sold.cost,
            };
        }

        // Also add any sold items that may have been deleted from the store
        for (const [key, sold] of Object.entries(soldAgg)) {
            if (!allProductsMap[key]) {
                const [pidStr, vidStr] = key.split('-');
                allProductsMap[key] = {
                    name: `Deleted Product #${pidStr}`,
                    product_id: parseInt(pidStr),
                    variant_id: vidStr !== '0' ? parseInt(vidStr) : null,
                    quantity: sold.quantity,
                    revenue: sold.revenue,
                    cost: sold.cost,
                    remaining_stock: 0,
                };
            }
        }

        const allProducts = Object.values(allProductsMap).sort((a, b) => b.quantity - a.quantity);

        // 9. Calculate totals
        const grossRevenue = orders.reduce((acc, o) => acc + (o.grand_total || 0), 0);
        const totalProductCost = Object.values(soldAgg).reduce((acc, s) => acc + s.cost, 0);
        const netProfit = grossRevenue - totalProductCost - totalExpenses;
        const profitMargin = grossRevenue > 0 ? (netProfit / grossRevenue) * 100 : 0;

        // Unique customers
        const uniqueCustomers = new Set(orders.map(o => o.customer_id).filter(Boolean));
        const customerCount = uniqueCustomers.size;

        // 10. Get staff names
        const staffIds = [...new Set(orders.map(o => o.created_by_customer_id).filter(Boolean))];
        let staffNameMap: Record<number, string> = {};
        if (staffIds.length > 0) {
            const { data: customers } = await supabaseAdmin.schema('store')
                .from('customers')
                .select('id, name')
                .in('id', staffIds);
            staffNameMap = (customers || []).reduce((acc: Record<number, string>, c: any) => {
                acc[c.id] = c.name || 'Unknown';
                return acc;
            }, {});
        }

        // Top staff
        const staffAgg: Record<number, { name: string; orderCount: number; totalSales: number }> = {};
        for (const order of orders) {
            const staffId = order.created_by_customer_id;
            if (!staffId) continue;
            if (!staffAgg[staffId]) {
                staffAgg[staffId] = { name: staffNameMap[staffId] || 'Unknown', orderCount: 0, totalSales: 0 };
            }
            staffAgg[staffId].orderCount++;
            staffAgg[staffId].totalSales += order.grand_total || 0;
        }
        const topStaff = Object.values(staffAgg).sort((a, b) => b.totalSales - a.totalSales);

        // Payment breakdown
        const paymentAgg: Record<string, { method: string; count: number; total: number }> = {};
        for (const order of orders) {
            const method = order.payment_method || 'Unknown';
            if (!paymentAgg[method]) paymentAgg[method] = { method, count: 0, total: 0 };
            paymentAgg[method].count++;
            paymentAgg[method].total += order.grand_total || 0;
        }
        const paymentBreakdown = Object.values(paymentAgg);

        return {
            totalSales: grossRevenue,
            orderCount: orders.length,
            customerCount,
            allProducts,
            topStaff,
            paymentBreakdown,
            financialSummary: {
                grossRevenue,
                totalProductCost,
                totalExpenses,
                netProfit,
                profitMargin,
                expenses: bazaarExpenses,
            },
        };
    }

    async getAllBazaarsWithStats(): Promise<(Bazaar & { totalSales: number; orderCount: number })[]> {
        const bazaars = await this.getAllBazaars();
        const result: (Bazaar & { totalSales: number; orderCount: number })[] = [];

        for (const bazaar of bazaars) {
            const { data: orders } = await supabaseAdmin.schema('store')
                .from('orders')
                .select('grand_total')
                .eq('bazaar_id', bazaar.id)
                .not('status', 'in', '(cancelled,refunded,returned)');

            const totalSales = (orders || []).reduce((acc, o) => acc + (o.grand_total || 0), 0);
            result.push({ ...bazaar, totalSales, orderCount: (orders || []).length });
        }

        return result;
    }

    // ===================== BAZAAR EXPENSES CRUD =====================

    async getBazaarExpenses(bazaarId: number): Promise<BazaarExpense[]> {
        console.log(`[IAdminRepository] getBazaarExpenses called for bazaarId: ${bazaarId}`);
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bazaar_expenses')
            .select('*')
            .eq('bazaar_id', bazaarId)
            .order('created_at', { ascending: true });

        if (error) {
            console.error("[IAdminRepository] getBazaarExpenses error:", error);
            throw error;
        }
        return (data || []) as BazaarExpense[];
    }

    async addBazaarExpense(expense: Partial<BazaarExpense>): Promise<number> {
        console.log("[IAdminRepository] addBazaarExpense called with:", expense);
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bazaar_expenses')
            .insert(expense)
            .select('id')
            .single();

        if (error) {
            console.error("[IAdminRepository] addBazaarExpense error:", error);
            throw error;
        }
        return data.id;
    }

    async updateBazaarExpense(expense: Partial<BazaarExpense>): Promise<void> {
        console.log("[IAdminRepository] updateBazaarExpense called with:", expense);
        const { id, ...updateData } = expense;
        if (!id) throw new Error("Expense ID is required for update");

        const { error } = await supabaseAdmin.schema('store')
            .from('bazaar_expenses')
            .update(updateData)
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] updateBazaarExpense error:", error);
            throw error;
        }
    }

    async deleteBazaarExpense(id: number): Promise<void> {
        console.log("[IAdminRepository] deleteBazaarExpense called with id:", id);
        const { error } = await supabaseAdmin.schema('store')
            .from('bazaar_expenses')
            .delete()
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] deleteBazaarExpense error:", error);
            throw error;
        }
    }

    // ===================== BUNDLES =====================

    async getAllBundles(): Promise<BundleAdminView[]> {
        console.log("[IAdminRepository] getAllBundles called.");
        const { data: bundles, error: bundlesError } = await supabaseAdmin.schema('store')
            .from('bundles')
            .select('*, category:category_id(id, name_en, name_ar)')
            .order('display_order', { ascending: true })
            .order('created_at', { ascending: false });

        if (bundlesError) {
            console.error("[IAdminRepository] getAllBundles error:", bundlesError);
            throw bundlesError;
        }

        if (!bundles || bundles.length === 0) return [];

        // Fetch bundle items
        const { data: items, error: itemsError } = await supabaseAdmin.schema('store')
            .from('bundle_items')
            .select(`
                *,
                product:product_id(id, name, name_ar, image_url, price, discount, stock),
                variant:variant_id(id, name_en, name_ar, image, price, discount, stock)
            `)
            .order('sort_order', { ascending: true });

        if (itemsError) {
            console.error("[IAdminRepository] getAllBundles items error:", itemsError);
            throw itemsError;
        }

        // Map items by bundle_id
        const itemsByBundleId: Record<number, any[]> = {};
        for (const item of (items || [])) {
            if (!itemsByBundleId[item.bundle_id]) {
                itemsByBundleId[item.bundle_id] = [];
            }
            itemsByBundleId[item.bundle_id].push(item);
        }

        return bundles.map((b: any) => {
            const rawItems = itemsByBundleId[b.id] || [];
            const mappedItems: BundleItemView[] = rawItems.map((item: any) => {
                const prod = item.product || {};
                const vr = item.variant || {};
                const hasVariant = !!item.variant_id;

                const price = hasVariant ? (vr.price ?? prod.price ?? 0) : (prod.price ?? 0);
                const discount = hasVariant ? (vr.discount ?? prod.discount ?? 0) : (prod.discount ?? 0);
                const stock = hasVariant ? (vr.stock ?? 0) : (prod.stock ?? 0);

                return {
                    id: item.id,
                    bundle_id: item.bundle_id,
                    product_id: item.product_id,
                    variant_id: item.variant_id,
                    quantity: item.quantity,
                    notes: item.notes || '',
                    sort_order: item.sort_order || 0,
                    product_name_en: prod.name || '',
                    product_name_ar: prod.name_ar || '',
                    product_image: prod.image_url || '',
                    variant_name_en: vr.name_en || '',
                    variant_name_ar: vr.name_ar || '',
                    variant_image: vr.image || '',
                    price,
                    discount,
                    stock
                };
            });

            const original_total = mappedItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
            let final_price = original_total;
            if (b.pricing_type === 'fixed_price') {
                final_price = b.fixed_price;
            } else if (b.pricing_type === 'percentage_discount') {
                final_price = original_total * (1 - (b.discount_value || 0) / 100);
            } else if (b.pricing_type === 'fixed_amount_discount') {
                final_price = Math.max(0, original_total - (b.discount_value || 0));
            }

            return {
                ...b,
                category_name_en: b.category?.name_en || '',
                category_name_ar: b.category?.name_ar || '',
                category: b.category,
                items: mappedItems,
                item_count: mappedItems.length,
                original_total,
                final_price
            };
        });
    }

    async getBundleById(id: number): Promise<BundleAdminView | null> {
        console.log(`[IAdminRepository] getBundleById called for id: ${id}`);
        const { data: b, error: bundleError } = await supabaseAdmin.schema('store')
            .from('bundles')
            .select('*, category:category_id(id, name_en, name_ar)')
            .eq('id', id)
            .maybeSingle();

        if (bundleError) {
            console.error("[IAdminRepository] getBundleById error:", bundleError);
            throw bundleError;
        }

        if (!b) return null;

        // Fetch bundle items
        const { data: items, error: itemsError } = await supabaseAdmin.schema('store')
            .from('bundle_items')
            .select(`
                *,
                product:product_id(id, name, name_ar, image_url, price, discount, stock),
                variant:variant_id(id, name_en, name_ar, image, price, discount, stock)
            `)
            .eq('bundle_id', id)
            .order('sort_order', { ascending: true });

        if (itemsError) {
            console.error("[IAdminRepository] getBundleById items error:", itemsError);
            throw itemsError;
        }

        const mappedItems: BundleItemView[] = (items || []).map((item: any) => {
            const prod = item.product || {};
            const vr = item.variant || {};
            const hasVariant = !!item.variant_id;

            const price = hasVariant ? (vr.price ?? prod.price ?? 0) : (prod.price ?? 0);
            const discount = hasVariant ? (vr.discount ?? prod.discount ?? 0) : (prod.discount ?? 0);
            const stock = hasVariant ? (vr.stock ?? 0) : (prod.stock ?? 0);

            return {
                id: item.id,
                bundle_id: item.bundle_id,
                product_id: item.product_id,
                variant_id: item.variant_id,
                quantity: item.quantity,
                notes: item.notes || '',
                sort_order: item.sort_order || 0,
                product_name_en: prod.name || '',
                product_name_ar: prod.name_ar || '',
                product_image: prod.image_url || '',
                variant_name_en: vr.name_en || '',
                variant_name_ar: vr.name_ar || '',
                variant_image: vr.image || '',
                price,
                discount,
                stock
            };
        });

        const original_total = mappedItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
        let final_price = original_total;
        if (b.pricing_type === 'fixed_price') {
            final_price = b.fixed_price;
        } else if (b.pricing_type === 'percentage_discount') {
            final_price = original_total * (1 - (b.discount_value || 0) / 100);
        } else if (b.pricing_type === 'fixed_amount_discount') {
            final_price = Math.max(0, original_total - (b.discount_value || 0));
        }

        return {
            ...b,
            category_name_en: b.category?.name_en || '',
            category_name_ar: b.category?.name_ar || '',
            category: b.category,
            items: mappedItems,
            item_count: mappedItems.length,
            original_total,
            final_price
        };
    }

    async createBundle(bundle: Partial<BundleAdminView>): Promise<number> {
        console.log("[IAdminRepository] createBundle called with:", bundle);
        const { items, category, category_name_en, category_name_ar, item_count, original_total, final_price, ...bundleData } = bundle;

        // Insert bundle
        const { data, error } = await supabaseAdmin.schema('store')
            .from('bundles')
            .insert(bundleData)
            .select('id')
            .single();

        if (error) {
            console.error("[IAdminRepository] createBundle insert error:", error);
            throw error;
        }

        const bundleId = data.id;

        // Insert bundle items
        if (items && items.length > 0) {
            const itemsData = items.map((item, idx) => ({
                bundle_id: bundleId,
                product_id: item.product_id,
                variant_id: item.variant_id || null,
                quantity: item.quantity,
                notes: item.notes || '',
                sort_order: item.sort_order || idx
            }));

            const { error: itemsError } = await supabaseAdmin.schema('store')
                .from('bundle_items')
                .insert(itemsData);

            if (itemsError) {
                console.error("[IAdminRepository] createBundle items insert error:", itemsError);
                throw itemsError;
            }
        }

        return bundleId;
    }

    async updateBundle(bundle: Partial<BundleAdminView>): Promise<void> {
        console.log("[IAdminRepository] updateBundle called with:", bundle);
        const { id, items, category, category_name_en, category_name_ar, item_count, original_total, final_price, created_at, updated_at, ...bundleData } = bundle;

        if (!id) throw new Error("Bundle ID is required for update");

        // Update bundle
        const { error } = await supabaseAdmin.schema('store')
            .from('bundles')
            .update({ ...bundleData, updated_at: new Date().toISOString() })
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] updateBundle error:", error);
            throw error;
        }

        // Update items only if items array was explicitly provided in payload
        if (items !== undefined) {
            // Delete old items
            const { error: deleteError } = await supabaseAdmin.schema('store')
                .from('bundle_items')
                .delete()
                .eq('bundle_id', id);

            if (deleteError) {
                console.error("[IAdminRepository] updateBundle delete items error:", deleteError);
                throw deleteError;
            }

            // Insert new items
            if (items.length > 0) {
                const itemsData = items.map((item, idx) => ({
                    bundle_id: id,
                    product_id: item.product_id,
                    variant_id: item.variant_id || null,
                    quantity: item.quantity,
                    notes: item.notes || '',
                    sort_order: item.sort_order || idx
                }));

                const { error: itemsError } = await supabaseAdmin.schema('store')
                    .from('bundle_items')
                    .insert(itemsData);

                if (itemsError) {
                    console.error("[IAdminRepository] updateBundle items insert error:", itemsError);
                    throw itemsError;
                }
            }
        }
    }

    async deleteBundle(id: number): Promise<void> {
        console.log(`[IAdminRepository] deleteBundle called for id: ${id}`);
        const { error } = await supabaseAdmin.schema('store')
            .from('bundles')
            .delete()
            .eq('id', id);

        if (error) {
            console.error("[IAdminRepository] deleteBundle error:", error);
            throw error;
        }
    }

    async duplicateBundle(id: number): Promise<number> {
        console.log(`[IAdminRepository] duplicateBundle called for id: ${id}`);
        const bundle = await this.getBundleById(id);
        if (!bundle) throw new Error("Bundle not found to duplicate");

        const timestamp = Date.now().toString().slice(-4);
        const duplicatedName = `${bundle.name} (Copy)`;
        const duplicatedSlug = `${bundle.slug}-copy-${timestamp}`;

        const { id: _, items, category, category_name_en, category_name_ar, item_count, original_total, final_price, created_at, updated_at, ...bundleData } = bundle;

        const newBundleData = {
            ...bundleData,
            name: duplicatedName,
            slug: duplicatedSlug,
            status: 'draft' as const
        };

        const newId = await this.createBundle({
            ...newBundleData,
            items: items.map(item => ({ ...item, id: 0, bundle_id: 0 }))
        });

        return newId;
    }

    async getAllProducts(): Promise<any[]> {
        console.log("[IAdminRepository] getAllProducts called.");
        const { data, error } = await supabaseAdmin.schema('store')
            .from('products')
            .select('id, name, name_ar, price, discount, image_url, stock, slug, category_id')
            .order('name', { ascending: true });

        if (error) {
            console.error("[IAdminRepository] getAllProducts error:", error);
            throw error;
        }

        return data || [];
    }

    async getProductsByCategory(categoryId: number): Promise<any[]> {
        console.log(`[IAdminRepository] getProductsByCategory called for categoryId: ${categoryId}`);
        
        // Fetch products linked via product_categories
        const { data: catProds, error: catProdsError } = await supabaseAdmin.schema('store')
            .from('product_categories')
            .select('product_id')
            .eq('category_id', categoryId);

        if (catProdsError) {
            console.error("[IAdminRepository] getProductsByCategory catProds error:", catProdsError);
            throw catProdsError;
        }

        const productIds = (catProds || []).map(cp => cp.product_id);
        
        // Single category fallback schema
        const { data: fallbackProds, error: fallbackError } = await supabaseAdmin.schema('store')
            .from('products')
            .select('id')
            .eq('category_id', categoryId);
            
        if (!fallbackError && fallbackProds) {
            fallbackProds.forEach(p => {
                if (!productIds.includes(p.id)) productIds.push(p.id);
            });
        }

        if (productIds.length === 0) return [];

        const { data: products, error } = await supabaseAdmin.schema('store')
            .from('products')
            .select('id, name, name_ar, price, discount, image_url, stock, slug')
            .in('id', productIds)
            .eq('is_visible', true);

        if (error) {
            console.error("[IAdminRepository] getProductsByCategory error:", error);
            throw error;
        }

        return products || [];
    }

    async getVariantsByProduct(productId: number): Promise<any[]> {
        console.log(`[IAdminRepository] getVariantsByProduct called for productId: ${productId}`);
        const { data, error } = await supabaseAdmin.schema('store')
            .from('product_variants')
            .select('id, product_id, name_en, name_ar, price, stock, discount, image, slug')
            .eq('product_id', productId)
            .eq('is_visible', true);

        if (error) {
            console.error("[IAdminRepository] getVariantsByProduct error:", error);
            throw error;
        }

        return data || [];
    }
}
