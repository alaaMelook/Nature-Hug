'use server';

import { CartItem } from '@/domain/entities/views/shop/productView';
import { ViewAllProducts } from '@/domain/use-case/store/viewAllProducts';
import { createSupabaseServiceClient } from '@/data/datasources/supabase/server';
import { formatVariantLabel } from '@/lib/utils/variantCombinations';

export async function validateCart(cart: CartItem[], lang: LangKey = 'ar'): Promise<{ items: CartItem[], removed: { slug: string, quantity: number, reason: string }[] }> {
    if (cart.length === 0) {
        return { items: [], removed: [] }
    }

    const slugs = cart.map(item => item.slug);
    const products = await new ViewAllProducts(lang).batchBySlugs(slugs);

    const productMap = new Map(
        products.map(p => [p.slug, p])
    );

    // Fetch authoritative variant availability/stock/SKU for non-bundle variant items
    const variantIds = Array.from(
        new Set(
            cart
                .filter(i => !i.slug.startsWith('bundle-') && i.variant_id && i.variant_id > 0)
                .map(i => Number(i.variant_id))
        )
    );
    const variantMap = new Map<number, any>();
    if (variantIds.length > 0) {
        try {
            const supabase = await createSupabaseServiceClient();
            const { data: variantRows } = await supabase
                .schema('store')
                .from('product_variants')
                .select('*')
                .in('id', variantIds);
            for (const v of variantRows || []) {
                variantMap.set(Number(v.id), v);
            }
        } catch (err) {
            console.warn('[validateCart] Failed to fetch variant rows:', err);
        }
    }

    const validatedItems: CartItem[] = [];
    const removedItems: { slug: string, quantity: number, reason: string }[] = [];

    for (const item of cart) {
        const isBundle = item.slug.startsWith('bundle-');
        const product = productMap.get(item.slug);
        const variantRow = !isBundle && item.variant_id ? variantMap.get(Number(item.variant_id)) : null;

        // Bundle handling
        if (isBundle) {
            if (!product) {
                removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'NOT_FOUND' });
                continue;
            }
            if (product.stock <= 0) {
                removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'OUT_OF_STOCK' });
                continue;
            }
            const quantity = item.quantity > product.stock ? product.stock : item.quantity;
            validatedItems.push({
                ...product,
                name: item.name || product.name,
                price: item.price !== undefined ? item.price : product.price,
                original_price: item.original_price !== undefined ? item.original_price : product.original_price,
                discount: item.discount !== undefined ? item.discount : product.discount,
                selected_variants: item.selected_variants,
                product_type: 'bundle',
                quantity,
            });
            continue;
        }

        // If item is a specific variant combination, validate against authoritative variant row
        if (variantRow) {
            if (variantRow.is_visible === false || variantRow.is_available === false) {
                removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'UNAVAILABLE' });
                continue;
            }
            const stock = Number(variantRow.stock ?? 0);
            if (stock <= 0) {
                removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'OUT_OF_STOCK' });
                continue;
            }
            const quantity = item.quantity > stock ? stock : item.quantity;
            const variantLabel = item.variant_label || formatVariantLabel(item.variant_attributes, lang);
            validatedItems.push({
                ...(product || item),
                id: product?.id || item.id,
                product_id: variantRow.product_id || product?.product_id || item.product_id,
                variant_id: variantRow.id,
                name: (lang === 'ar' ? (variantRow.name_ar || variantRow.name_en) : (variantRow.name_en || variantRow.name_ar)) || product?.name || item.name,
                price: Number(variantRow.price ?? product?.price ?? item.price ?? 0),
                discount: Number(variantRow.discount ?? product?.discount ?? 0),
                stock,
                image: variantRow.image || product?.image || item.image || null,
                slug: variantRow.slug || item.slug,
                sku: variantRow.sku ?? item.sku ?? null,
                variant_attributes: item.variant_attributes || null,
                variant_label: variantLabel || null,
                quantity,
            });
            continue;
        }

        // Product no longer exists
        if (!product) {
            removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'NOT_FOUND' });
            continue;
        }

        // Out of stock
        if (product.stock <= 0) {
            removedItems.push({ slug: item.slug, quantity: item.quantity, reason: 'OUT_OF_STOCK' });
            continue;
        }

        const quantity = item.quantity > product.stock ? product.stock : item.quantity;

        validatedItems.push({
            ...product,
            sku: item.sku ?? null,
            variant_attributes: item.variant_attributes ?? null,
            variant_label: item.variant_label ?? null,
            quantity,
        });
    }

    return {
        items: validatedItems,
        removed: removedItems,
    };
}
