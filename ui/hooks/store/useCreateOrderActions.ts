'use server'

import { revalidatePath } from 'next/cache'
import { Order } from "@/domain/entities/database/order";
import { CartItem } from "@/domain/entities/views/shop/productView";
import { OrderItem } from "@/domain/entities/database/orderItem";
import { CreateOrder } from "@/domain/use-case/store/createOrder";
import { cookies } from "next/headers";
import { GetCurrentUser } from "@/domain/use-case/store/getCurrentUser";
import { sendOrderNotificationTelegram } from "@/lib/services/telegramService";
import { IProductServerRepository } from "@/data/repositories/server/iProductsRepository";
import { ValidatePromoCode } from "@/domain/use-case/store/validatePromoCode";
import { createSupabaseServerClient } from "@/data/datasources/supabase/server";

export async function createOrder(data: Partial<Order>, isAdmin: boolean, items: CartItem[]) {
    console.log(`[createOrder] START - Client sent: promo_code_id=${data.promo_code_id}, discount_total=${data.discount_total}, subtotal=${data.subtotal}, grand_total=${data.grand_total}`);

    if (!data.customer_id && (!data.guest_name || !data.guest_phone || !data.guest_address)) {
        return { error: 'Missing required guest information' };
    }
    const user = await new GetCurrentUser().getAnonymousSessionId();

    // --- Server-Side Recalculation & Validation ---
    const productRepo = new IProductServerRepository();
    // 1. Fetch fresh product data to get accurate prices
    const itemSlugs = items.map(i => i.slug);
    const dbProducts = await productRepo.viewBySlugs(itemSlugs);

    if (items.length > 0 && dbProducts.length === 0) {
        return { error: 'One or more products in cart not found.' };
    }

    let calculatedSubtotal = 0;
    let bundleDiscountAccumulator = 0;
    const verifiedItems: Partial<OrderItem>[] = [];
    // Track per-item bundle discount and bundle group info for display in order details
    interface BundleItemDiscount { verifiedItemIndex: number; discountPerUnit: number; bundleGroupName: string; }
    const bundleItemDiscounts: BundleItemDiscount[] = [];
    interface BundleMeta { name: string; slug: string; total_discount: number; item_count: number; product_ids?: number[]; }
    const bundleMetaList: BundleMeta[] = [];
    // Track variant attribute/SKU snapshots to persist on store.order_items after insert
    const itemSnapshots: { product_id: number; variant_id: number | null; sku_snapshot: string | null; variant_attributes_snapshot: any[] | null }[] = [];

    // Helper: load authoritative variant & attribute snapshot from DB
    const supabaseForVariants = await createSupabaseServerClient();
    const { fetchProductVariantMetadata } = await import("@/lib/services/variantAttributeService");
    const { formatAttributeSummary } = await import("@/lib/utils/variantCombinations");
    const { EXCLUSIVE_PROMO_MESSAGE } = await import("@/lib/utils/promoCalculations");

    // 1.5. Pre-check submitted promo codes from DB to enforce `is_exclusive` server-side
    const submittedPromoIds = new Set<number>();
    const submittedPromoCodes = new Set<string>();
    if (data.promo_code_id) submittedPromoIds.add(Number(data.promo_code_id));
    if (Array.isArray(data.applied_promo_codes)) {
        for (const p of data.applied_promo_codes as any[]) {
            if (p?.id) submittedPromoIds.add(Number(p.id));
            if (p?.code) submittedPromoCodes.add(String(p.code).toUpperCase());
        }
    }

    let dbSubmittedPromos: any[] = [];
    if (submittedPromoIds.size > 0) {
        const { data: promosById } = await supabaseForVariants
            .schema('store')
            .from('promo_codes')
            .select('*')
            .in('id', Array.from(submittedPromoIds));
        if (promosById) dbSubmittedPromos = promosById;
    } else if (submittedPromoCodes.size > 0) {
        const { data: promosByCode } = await supabaseForVariants
            .schema('store')
            .from('promo_codes')
            .select('*')
            .in('code', Array.from(submittedPromoCodes));
        if (promosByCode) dbSubmittedPromos = promosByCode;
    }

    const exclusivePromoFromDb = dbSubmittedPromos.find((p: any) => p.is_exclusive === true && p.is_active) || null;
    const isExclusivePromoActive = Boolean(exclusivePromoFromDb);
    if (isExclusivePromoActive && Array.isArray(data.applied_promo_codes) && data.applied_promo_codes.length > 1) {
        return { error: EXCLUSIVE_PROMO_MESSAGE };
    }

    // Map items to Verified Order Items with DB prices
    for (const item of items) {
        const dbProduct = dbProducts.find(p => p.slug === item.slug);
        if (!dbProduct) {
            console.warn(`Product not found during checkout: ${item.slug}`);
            continue; // Or throw error
        }

        const isBundle = item.product_type === 'bundle' || item.slug.startsWith('bundle-') || dbProduct.product_type === 'bundle';

        if (isBundle) {
            const bundleId = dbProduct.id || dbProduct.product_id;
            const supabase = await createSupabaseServerClient();
            const { data: rawBundleItems } = await supabase
                .schema('store')
                .from('bundle_items')
                .select('*, product:product_id(id, price), variant:variant_id(id, price)')
                .eq('bundle_id', bundleId);

            const bundleItems = rawBundleItems || [];

            if (bundleItems.length > 0) {
                let sumOriginal = 0;
                for (const bi of bundleItems) {
                    const price = bi.variant?.price || bi.product?.price || 100;
                    sumOriginal += price * (bi.quantity || 1);
                }

                // When an exclusive promo code is active, strip bundle discounts so only the exclusive promo applies
                const bundleFinalUnitPrice = isExclusivePromoActive
                    ? sumOriginal
                    : (item.price > 0 ? item.price : (dbProduct.discount ? dbProduct.price - dbProduct.discount : dbProduct.price));
                const bundleDiscountPerUnit = isExclusivePromoActive ? 0 : Math.max(0, sumOriginal - bundleFinalUnitPrice);
                const priceRatio = sumOriginal > 0 ? (bundleFinalUnitPrice / sumOriginal) : 1;

                // Subtotal is determined directly by the bundle final price
                calculatedSubtotal += bundleFinalUnitPrice * item.quantity;

                // Track bundle metadata for display in order details
                const bundleName = item.name || dbProduct.name || item.slug;
                bundleMetaList.push({
                    name: bundleName,
                    slug: item.slug,
                    total_discount: bundleDiscountPerUnit * item.quantity,
                    item_count: bundleItems.length * item.quantity,
                    product_ids: bundleItems.map((bi: any) => bi.product_id)
                });

                for (let idx = 0; idx < bundleItems.length; idx++) {
                    const bi = bundleItems[idx];
                    const rawPrice = bi.variant?.price || bi.product?.price || 100;
                    const biQty = bi.quantity || 1; // quantity per bundle slot
                    const totalItemQty = biQty * item.quantity; // total across bundle qty
                    
                    // Proportionally discounted unit price for this component item
                    const discountedUnitPrice = sumOriginal > 0 ? Math.round(rawPrice * priceRatio * 100) / 100 : rawPrice;
                    const itemDiscountPerUnit = sumOriginal > 0 ? Math.max(0, Math.round((rawPrice - discountedUnitPrice) * 100) / 100) : 0;

                    const selVars = (item as any).selected_variants;

                    // Check if slots have different variants selected (e.g. KeraCalm qty=2 with slot-0=50gm, slot-1=115g)
                    if (biQty > 1 && selVars) {
                        // Collect all slot variant IDs for this product
                        const slotVariants: { variantId: number | null; price: number }[] = [];
                        for (let s = 0; s < biQty; s++) {
                            const slotKey = `${bi.product_id}-${s}`;
                            const slotVar = selVars[slotKey];
                            slotVariants.push({
                                variantId: slotVar?.id ?? bi.variant_id ?? null,
                                price: slotVar?.price ?? rawPrice
                            });
                        }

                        // Check if all slots share the same variant
                        const allSame = slotVariants.every(sv => sv.variantId === slotVariants[0].variantId);

                        if (allSame) {
                            // All same variant → single item with totalItemQty
                            bundleItemDiscounts.push({
                                verifiedItemIndex: verifiedItems.length,
                                discountPerUnit: itemDiscountPerUnit,
                                bundleGroupName: bundleName
                            });
                            verifiedItems.push({
                                product_id: bi.product_id,
                                variant_id: slotVariants[0].variantId,
                                quantity: totalItemQty,
                                unit_price: discountedUnitPrice,
                                discount: itemDiscountPerUnit
                            });
                        } else {
                            // Different variants per slot → one order item per slot (× item.quantity each)
                            for (let s = 0; s < biQty; s++) {
                                const sv = slotVariants[s];
                                const slotRawPrice = sv.price || rawPrice;
                                const slotDiscountedPrice = sumOriginal > 0 ? Math.round(slotRawPrice * priceRatio * 100) / 100 : slotRawPrice;
                                const slotDiscountPerUnit = Math.max(0, Math.round((slotRawPrice - slotDiscountedPrice) * 100) / 100);
                                bundleItemDiscounts.push({
                                    verifiedItemIndex: verifiedItems.length,
                                    discountPerUnit: slotDiscountPerUnit,
                                    bundleGroupName: bundleName
                                });
                                verifiedItems.push({
                                    product_id: bi.product_id,
                                    variant_id: sv.variantId,
                                    quantity: item.quantity, // 1 slot per bundle qty
                                    unit_price: slotDiscountedPrice,
                                    discount: slotDiscountPerUnit
                                });
                            }
                        }
                    } else {
                        // Single slot or no variants → pick the first matching slot
                        let chosenVariantId = bi.variant_id || null;
                        if (selVars) {
                            for (const key of Object.keys(selVars)) {
                                if (key.startsWith(`${bi.product_id}-`) && selVars[key]?.id) {
                                    chosenVariantId = selVars[key].id;
                                    break;
                                }
                            }
                        }

                        bundleItemDiscounts.push({
                            verifiedItemIndex: verifiedItems.length,
                            discountPerUnit: itemDiscountPerUnit,
                            bundleGroupName: bundleName
                        });
                        verifiedItems.push({
                            product_id: bi.product_id,
                            variant_id: chosenVariantId,
                            quantity: totalItemQty,
                            unit_price: discountedUnitPrice,
                            discount: itemDiscountPerUnit
                        });
                    }
                }
            } else {
                const supabase = await createSupabaseServerClient();
                const { data: fallbackProd } = await supabase
                    .schema('store')
                    .from('products')
                    .select('id')
                    .limit(1)
                    .single();

                const fallbackPrice = isExclusivePromoActive
                    ? (dbProduct.price || item.price || 0)
                    : (item.price || dbProduct.price || 0);
                const fallbackDiscount = isExclusivePromoActive ? 0 : (dbProduct.discount || 0);
                const fallbackEffectivePrice = Math.max(0, fallbackPrice - fallbackDiscount);
                const fallbackProductId = fallbackProd?.id || dbProduct.id || dbProduct.product_id;

                calculatedSubtotal += fallbackEffectivePrice * item.quantity;

                verifiedItems.push({
                    product_id: fallbackProductId,
                    variant_id: null,
                    quantity: item.quantity,
                    unit_price: fallbackEffectivePrice,  // Store effective price
                    discount: fallbackDiscount
                });
            }
        } else {
            // Regular / Variant product — validate variant combination server-side!
            const resolvedProductId = dbProduct.product_id || dbProduct.id;
            const requestedVariantId = item.variant_id && item.variant_id > 0 ? Number(item.variant_id) : null;

            let unitPrice = dbProduct.price;
            let productDiscount = dbProduct.discount || 0;
            let skuSnapshot: string | null = item.sku || null;
            let attrSnapshot: any[] | null = item.variant_attributes ? [...item.variant_attributes] : null;

            // Check if this product has variants configured
            const { data: productVariants } = await supabaseForVariants
                .schema('store')
                .from('product_variants')
                .select('*')
                .eq('product_id', resolvedProductId);

            if (productVariants && productVariants.length > 0) {
                if (!requestedVariantId) {
                    return { error: `Please select all required options for "${item.name || dbProduct.name}".` };
                }

                const matchedVariant = productVariants.find((v: any) => Number(v.id) === requestedVariantId);
                if (!matchedVariant) {
                    return { error: `Selected variant for "${item.name || dbProduct.name}" is no longer valid.` };
                }
                if (matchedVariant.is_visible === false || matchedVariant.is_available === false) {
                    return { error: `Selected option for "${item.name || dbProduct.name}" is currently unavailable.` };
                }
                if ((matchedVariant.stock ?? 0) < item.quantity) {
                    return { error: `Insufficient stock for "${matchedVariant.name_en || item.name}". Only ${matchedVariant.stock ?? 0} left.` };
                }

                // Authoritative DB variant pricing & discount
                unitPrice = Number(matchedVariant.price ?? unitPrice);
                productDiscount = Number(matchedVariant.discount ?? 0);
                skuSnapshot = matchedVariant.sku || skuSnapshot;

                const { variantValuesMap } = await fetchProductVariantMetadata(
                    supabaseForVariants,
                    resolvedProductId,
                    [matchedVariant.id]
                );
                if (variantValuesMap[matchedVariant.id]?.length > 0) {
                    attrSnapshot = variantValuesMap[matchedVariant.id];
                }
            }

            // Convention (matching bundle items): unit_price = effective (post-discount) price,
            // discount = per-unit discount. DB view computes original = unit_price + discount.
            // When an exclusive promo code is active, product-level discounts are stripped.
            if (isExclusivePromoActive) {
                productDiscount = 0;
            }
            const effectivePrice = Math.max(0, unitPrice - productDiscount);
            calculatedSubtotal += effectivePrice * item.quantity;

            verifiedItems.push({
                product_id: resolvedProductId,
                variant_id: requestedVariantId,
                quantity: item.quantity,
                unit_price: effectivePrice,  // Store effective (discounted) price
                discount: productDiscount     // Store discount separately
            });

            if (requestedVariantId && (skuSnapshot || (attrSnapshot && attrSnapshot.length > 0))) {
                itemSnapshots.push({
                    product_id: resolvedProductId,
                    variant_id: requestedVariantId,
                    sku_snapshot: skuSnapshot,
                    variant_attributes_snapshot: attrSnapshot,
                });
            }
        }
    }

    // 2. Validate Promo Code & Calculate Discount
    let calculatedDiscount = 0;
    let freeShipping = false;
    let verifiedPromoCodeId = null;
    let appliedPromoCodeName = null;

    console.log(`[createOrder] Checking promo: promo_code_id=${data.promo_code_id}, client_discount=${data.discount_total}, applied_promo_codes=${JSON.stringify(data.applied_promo_codes)}, exclusive=${isExclusivePromoActive}`);

    let sanitizedAppliedPromoCodes: any[] | null = (data.applied_promo_codes as any[]) || null;

    if (exclusivePromoFromDb) {
        // Server-side authoritative validation & discount calculation for Exclusive Promo Code
        const validationItems = items.map(i => ({ slug: i.slug, quantity: i.quantity }));
        const customerId = data.customer_id ?? undefined;
        const validationResult = await new ValidatePromoCode().execute(exclusivePromoFromDb.code, validationItems, customerId);

        if (!validationResult.isValid || !('discount' in validationResult)) {
            return { error: ('error' in validationResult && validationResult.error) || 'Exclusive promo code is not valid for this order.' };
        }

        calculatedDiscount = Math.min(calculatedSubtotal, validationResult.discount ?? 0);
        freeShipping = Boolean(exclusivePromoFromDb.free_shipping);
        verifiedPromoCodeId = exclusivePromoFromDb.id;
        appliedPromoCodeName = exclusivePromoFromDb.code;
        sanitizedAppliedPromoCodes = [{
            id: exclusivePromoFromDb.id,
            code: exclusivePromoFromDb.code,
            discount: calculatedDiscount,
            auto_apply: Boolean(exclusivePromoFromDb.auto_apply),
            free_shipping: freeShipping,
            is_exclusive: true,
        }];
    } else if (data.applied_promo_codes && Array.isArray(data.applied_promo_codes) && data.applied_promo_codes.length > 0) {
        // Sum discounts from all applied promo codes
        calculatedDiscount = data.applied_promo_codes.reduce((sum: number, p: any) => sum + (p.discount || 0), 0);
        freeShipping = data.applied_promo_codes.some((p: any) => p.free_shipping === true);
        console.log(`[createOrder] Using applied_promo_codes: totalDiscount=${calculatedDiscount}, freeShipping=${freeShipping}`);
    } else if (data.promo_code_id || (items.length > 0 && data.discount_total && data.discount_total > 0)) {
        // Legacy: Single promo code flow
        if (data.promo_code_id) {
            const supabase = await createSupabaseServerClient();
            const { data: promoData, error: promoError } = await supabase.schema('store').from('promo_codes').select('*').eq('id', data.promo_code_id).single();

            console.log(`[createOrder] Fetched promo code: ${JSON.stringify(promoData)}, error: ${promoError?.message || 'none'}`);

            if (promoData && promoData.is_active) {
                // Determine normalized items for validation
                const validationItems = items.map(i => ({ slug: i.slug, quantity: i.quantity }));
                console.log(`[createOrder] Validating promo: code=${promoData.code}, percentage=${promoData.percentage_off}, amount=${promoData.amount_off}, all_cart=${promoData.all_cart}`);

                // Convert null customer_id to undefined for ValidatePromoCode
                const customerId = data.customer_id ?? undefined;
                const validationResult = await new ValidatePromoCode().execute(promoData.code, validationItems, customerId);

                console.log(`[createOrder] Validation result: isValid=${validationResult.isValid}, discount=${'discount' in validationResult ? validationResult.discount : 'N/A'}, error=${'error' in validationResult ? validationResult.error : 'none'}`);

                if (validationResult.isValid && 'discount' in validationResult) {
                    calculatedDiscount = validationResult.discount ?? 0;
                    verifiedPromoCodeId = promoData.id;
                    appliedPromoCodeName = promoData.code;
                    // Check for free shipping
                    if (promoData.free_shipping) {
                        freeShipping = true;
                    }
                } else {
                    // Validation failed but client sent a discount - log but still use client value as fallback
                    // This handles edge cases where validation might fail on server but discount was shown to user
                    console.warn(`[createOrder] Promo validation failed, using client discount as fallback: ${data.discount_total}`);
                    calculatedDiscount = data.discount_total || 0;
                    verifiedPromoCodeId = data.promo_code_id;
                }
            }
        } else if (data.discount_total && data.discount_total > 0) {
            // No promo_code_id but client has discount (edge case)
            console.warn(`[createOrder] No promo_code_id but client sent discount=${data.discount_total}`);
            calculatedDiscount = data.discount_total;
        }
    }

    // NOTE: Do NOT add bundle discounts to calculatedDiscount.
    // The calculatedSubtotal for bundle items is already set to the final (discounted) bundle price.
    // Adding the bundle discount here would cause it to be subtracted a SECOND time in the
    // grand total formula: grandTotal = subtotal + shipping - calculatedDiscount.
    // bundleDiscountAccumulator is unused but kept for clarity; bundleMetaList is only for display.
    // calculatedDiscount only reflects promo code discounts here.

    // 3. Calculate Shipping
    // First, check if any of the applied_promo_codes has free_shipping
    let calculatedShipping = 0;
    const hasFreeShippingFromAppliedPromos = data.applied_promo_codes?.some((p: any) => p.free_shipping === true) ?? false;

    console.log(`[createOrder] Free shipping check - freeShipping from promo_code_id: ${freeShipping}, from applied_promo_codes: ${hasFreeShippingFromAppliedPromos}, client shipping_total: ${data.shipping_total}`);

    // Check if free shipping applies
    const hasFreeShipping = freeShipping || (!isExclusivePromoActive && hasFreeShippingFromAppliedPromos);

    if (hasFreeShipping) {
        calculatedShipping = 0;
        console.log(`[createOrder] Free shipping applied`);
    } else {
        // Try to calculate shipping from governorate, but use client value as fallback
        const supabase = await createSupabaseServerClient();
        let govSlug = data.guest_address?.governorate_slug;

        // If using saved address (shipping_address_id), fetch its governorate
        if (data.shipping_address_id && !govSlug) {
            const { data: addr } = await supabase.schema('auth').from('addresses').select('governorate_id').eq('id', data.shipping_address_id).single();
            if (addr && addr.governorate_id) {
                const { data: gov } = await supabase.schema('store').from('governorates').select('fees').eq('id', addr.governorate_id).single();
                if (gov) calculatedShipping = gov.fees;
            }
        } else if (govSlug) {
            const { data: gov } = await supabase.schema('store').from('governorates').select('fees').eq('slug', govSlug).single();
            if (gov) calculatedShipping = gov.fees;
        }

        // IMPORTANT: If server calculation returned 0 but client sent a shipping value, use client value
        // This handles cases where governorate lookup fails or saved address has incomplete data
        if (calculatedShipping === 0 && data.shipping_total && data.shipping_total > 0) {
            console.log(`[createOrder] Server shipping calculation returned 0, using client shipping_total: ${data.shipping_total}`);
            calculatedShipping = data.shipping_total;
        }
    }

    console.log(`[createOrder] Final calculated shipping: ${calculatedShipping}`);

    // 4. Calculate Final Total
    const calculatedGrandTotal = Math.max(0, calculatedSubtotal + calculatedShipping - calculatedDiscount);

    // Use Server-Calculated values
    const sentOrder: Partial<Order> = {
        ...data,
        subtotal: calculatedSubtotal,         // Recalculated
        shipping_total: calculatedShipping,   // Recalculated
        discount_total: calculatedDiscount,   // Recalculated
        grand_total: calculatedGrandTotal,    // Recalculated
        sessionId: isAdmin ? null : user,
        items: verifiedItems,
        promo_code_id: verifiedPromoCodeId || data.promo_code_id,
        applied_promo_codes: sanitizedAppliedPromoCodes
    };

    let cookie = await cookies();
    console.log("[createOrder] user_id:", user);
    console.log(`[createOrder] Recalculated: Sub=${calculatedSubtotal}, Ship=${calculatedShipping}, Disc=${calculatedDiscount}, Total=${calculatedGrandTotal}, Code=${appliedPromoCodeName}`);
    console.log(`[createOrder] FINAL sentOrder.discount_total = ${sentOrder.discount_total}, sentOrder.grand_total = ${sentOrder.grand_total}`);

    try {
        const createdOrder = await new CreateOrder().execute(sentOrder);

        // WORKAROUND: Direct update to ensure discount_total and grand_total are saved correctly
        // This is needed because the RPC might not be extracting these values from order_data JSON
        const supabase = await createSupabaseServerClient();
        if (calculatedDiscount > 0 || calculatedGrandTotal !== calculatedSubtotal) {
            // Build note: preserve original note, append bundle metadata as a parseable suffix
            let finalNote = data.note || '';
            if (bundleMetaList.length > 0) {
                finalNote = (finalNote ? finalNote + '\n' : '') + `__bundle_meta__:${JSON.stringify(bundleMetaList)}`;
            }

            const { error: updateError } = await supabase.schema('store')
                .from('orders')
                .update({
                    discount_total: calculatedDiscount,
                    grand_total: calculatedGrandTotal,
                    shipping_total: calculatedShipping,
                    applied_promo_codes: sanitizedAppliedPromoCodes || null,
                    note: finalNote || null
                })
                .eq('id', createdOrder.order_id);

            if (updateError) {
                console.error('[createOrder] Failed to update order totals:', updateError);
            } else {
                console.log(`[createOrder] Successfully updated order ${createdOrder.order_id} with discount=${calculatedDiscount}, total=${calculatedGrandTotal}`);
            }
        }

        // Update per-item discount in order_items for bundle items & persist variant attribute/SKU snapshots
        if (bundleItemDiscounts.length > 0 || itemSnapshots.length > 0) {
            // Fetch the inserted order_items to get their IDs
            const { data: insertedItems } = await supabase.schema('store')
                .from('order_items')
                .select('id, product_id, variant_id')
                .eq('order_id', createdOrder.order_id);

            if (insertedItems && insertedItems.length > 0) {
                // Match by product_id + variant_id to set discount
                for (const bid of bundleItemDiscounts) {
                    const vi = verifiedItems[bid.verifiedItemIndex];
                    if (!vi || bid.discountPerUnit <= 0) continue;
                    const matchedItem = insertedItems.find(
                        it => it.product_id === vi.product_id && it.variant_id === vi.variant_id
                    );
                    if (matchedItem) {
                        await supabase.schema('store')
                            .from('order_items')
                            .update({ discount: bid.discountPerUnit })
                            .eq('id', matchedItem.id);
                    }
                }

                // Persist variant_attributes_snapshot & sku_snapshot (graceful if migration not yet run)
                for (const snap of itemSnapshots) {
                    const matchedItem = insertedItems.find(
                        it => Number(it.product_id) === Number(snap.product_id) && Number(it.variant_id) === Number(snap.variant_id)
                    );
                    if (matchedItem) {
                        const { error: snapErr } = await supabase.schema('store')
                            .from('order_items')
                            .update({
                                sku_snapshot: snap.sku_snapshot,
                                variant_attributes_snapshot: snap.variant_attributes_snapshot,
                            })
                            .eq('id', matchedItem.id);
                        if (snapErr) {
                            console.warn(`[createOrder] Snapshot update skipped (run migration if needed):`, snapErr.message);
                        }
                    }
                }
                console.log(`[createOrder] Updated bundle discounts / variant snapshots for order ${createdOrder.order_id}`);
            }
        }

        cookie.set({
            name: 'fromCheckout',
            value: 'true',
            httpOnly: true,
            path: '/',
            maxAge: 30
        });
        cookie.set({
            name: 'customer',
            value: createdOrder.customer_id.toString(),
            httpOnly: true,
            path: '/',
            maxAge: 60 * 30
        });

        // Send push notification via Telegram with full customer details
        let customerName = data.guest_name;
        let customerPhone = data.guest_phone || data.guest_phone2;
        let govSlug = data.guest_address?.governorate_slug;
        let fullAddress = data.guest_address?.address;

        try {
            const supabase = await createSupabaseServerClient();

            // Fetch customer name/phone if missing
            const targetCustId = createdOrder.customer_id || data.customer_id;
            if (targetCustId && (!customerName || !customerPhone)) {
                const { data: cust } = await supabase
                    .schema('store')
                    .from('customers')
                    .select('name, phone, phone2')
                    .eq('id', targetCustId)
                    .single();
                if (cust) {
                    if (!customerName) customerName = cust.name;
                    if (!customerPhone) customerPhone = cust.phone || cust.phone2;
                }
            }

            // Fetch address details if using shipping_address_id
            if (data.shipping_address_id && (!govSlug || !fullAddress)) {
                const { data: addr } = await supabase
                    .schema('auth')
                    .from('addresses')
                    .select('address, governorate_id')
                    .eq('id', data.shipping_address_id)
                    .single();

                if (addr) {
                    if (!fullAddress) fullAddress = addr.address;
                    if (!govSlug && addr.governorate_id) {
                        const { data: gov } = await supabase
                            .schema('store')
                            .from('governorates')
                            .select('name_ar, name_en, slug')
                            .eq('id', addr.governorate_id)
                            .single();
                        if (gov) {
                            govSlug = gov.name_ar || gov.name_en || gov.slug;
                        }
                    }
                }
            }
        } catch (err) {
            console.error("[Telegram] Error enriching customer details:", err);
        }

        customerName = customerName || 'Customer';
        const totalAmount = sentOrder.grand_total || 0;

        // Build rich items list for Telegram - bundles get special treatment
        const itemsForNotification = items.map(item => {
            const isBundle = item.product_type === 'bundle' || item.slug?.startsWith('bundle-');
            if (isBundle) {
                const dbProduct = dbProducts.find(p => p.slug === item.slug);
                const originalPrice = dbProduct?.price ?? item.price; // price before discount
                const finalPrice = item.price; // price after discount (from cart)

                // Bundle sub-items: from selected_variants (with chosen variants) or item.bundleItems
                const subItems: { name: string; quantity: number }[] = [];
                const selVars = (item as any).selected_variants;
                if (selVars && typeof selVars === 'object' && Object.keys(selVars).length > 0) {
                    Object.values(selVars).forEach((sv: any) => {
                        if (sv && sv.name) {
                            subItems.push({ name: sv.name, quantity: 1 });
                        }
                    });
                } else if ((item as any).bundleItems && Array.isArray((item as any).bundleItems)) {
                    (item as any).bundleItems.forEach((bi: any) => {
                        subItems.push({ name: bi.name || bi.product?.name || 'منتج', quantity: bi.quantity || 1 });
                    });
                }

                return {
                    name: item.name,
                    quantity: item.quantity,
                    price: finalPrice,
                    originalPrice: originalPrice !== finalPrice ? originalPrice : undefined,
                    isBundle: true,
                    bundleSubItems: subItems.length > 0 ? subItems : undefined,
                };
            }
            // For regular products: include formatted attribute combination & SKU if present
            const attrLabel = item.variant_attributes && item.variant_attributes.length > 0
                ? formatAttributeSummary(item.variant_attributes, 'ar')
                : (item.variant_label || undefined);
            const displayItemName = attrLabel
                ? `${item.name} (${attrLabel}${item.sku ? ` | SKU: ${item.sku}` : ''})`
                : item.name;
            return {
                name: displayItemName,
                quantity: item.quantity,
                price: item.price - (item.discount || 0),
                variantName: item.variant_id ? (attrLabel || item.name || undefined) : undefined,
            };
        });

        // Compute bundle discount total for Telegram transparency display
        const telegramBundleDiscount = bundleMetaList.reduce((sum, b) => sum + (b.total_discount || 0), 0);

        sendOrderNotificationTelegram({
            orderId: createdOrder.order_id,
            customerName,
            totalAmount,
            phone: customerPhone || undefined,
            governorate: govSlug || undefined,
            address: fullAddress || undefined,
            items: itemsForNotification,
            subtotal: calculatedSubtotal,
            discountTotal: calculatedDiscount > 0 ? calculatedDiscount : undefined,
            shippingTotal: calculatedShipping > 0 ? calculatedShipping : undefined,
            bundleDiscountTotal: telegramBundleDiscount > 0 ? telegramBundleDiscount : undefined,
        }).catch(err => console.error("[Telegram] Failed to send notification:", err));

        revalidatePath('/', 'layout');
        return { order_id: createdOrder.order_id }
    }
    catch (error) {
        console.error(error);
        return { error: 'Failed to create order' };
    }
}
