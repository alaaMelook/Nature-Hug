"use client"
import { useCallback, useEffect, useMemo, useState } from "react";
import Skeleton from "@mui/material/Skeleton";
import { useTranslation } from "react-i18next";
import BuyNowButton from "@/ui/components/store/BuyNowButton";
import AddToCartButton from "@/ui/components/store/CartButton";
import { CollapsibleSection } from "@/ui/components/store/CollapsibleSection";
import Counter from "@/ui/components/store/Counter";
import ImageCarousel from "@/ui/components/store/ImageCarousel";
import { StarRating } from "@/ui/components/store/StarRating";
import { AlertCircle, CheckCircle, Info, Minus, ShoppingBag } from "lucide-react";
import { ReviewsSlider } from "@/ui/components/store/ReviewsSlider";
import Link from "next/link";
import { ProductDetailView, ProductVariantView } from "@/domain/entities/views/shop/productDetailView";
import { ProductView } from "@/domain/entities/views/shop/productView";
import SimilarProductsScroll from "@/ui/components/store/SimilarProductsScroll";
import { motion } from "framer-motion";
import { WishlistButton } from "@/ui/components/store/WishlistButton";
import { trackViewItem } from "@/lib/analytics/gtag";
import {
    findMatchingVariant,
    formatVariantLabel,
    getAttributeValueAvailability,
    getMissingRequiredAttributes,
    isVariantSelectable,
} from "@/lib/utils/variantCombinations";


export function ProductDetailScreen({ initProduct: product, similarProducts = [] }: { initProduct: ProductDetailView | null, similarProducts?: ProductView[] }) {
    const { t, i18n } = useTranslation();
    const isAr = i18n.language === "ar";
    const [activeSection, setActiveSection] = useState<String | null>(null);
    const [quantity, setQuantity] = useState<number>(1);

    // Multi-attribute variant selection state: attribute_id -> value_id
    const attributeGroups = product?.attributes || [];
    const hasAttributeSelector = attributeGroups.length > 0 && (product?.variants?.length || 0) > 0;
    const isMultiAttribute = attributeGroups.length > 1;
    const hasLegacyVariantLinks = !hasAttributeSelector && (product?.variants?.length || 0) > 0;

    // Pre-select attributes when arriving directly at a variant slug URL
    const initialSelections = useMemo(() => {
        if (!product || !hasAttributeSelector || !product.variant_id) return {};
        const currentVariant = product.variants.find((v) => v.id === product.variant_id);
        if (!currentVariant || !currentVariant.attribute_values) return {};
        const map: Record<number, number> = {};
        for (const av of currentVariant.attribute_values) {
            map[av.attribute_id] = av.value_id;
        }
        return map;
    }, [product, hasAttributeSelector]);

    const [selectedAttributes, setSelectedAttributes] = useState<Record<number, number | undefined>>(initialSelections);

    // Sync initial selection if route changes to another product/variant slug
    useEffect(() => {
        setSelectedAttributes(initialSelections);
        setQuantity(1);
    }, [initialSelections, product?.slug]);

    const selectableVariants = useMemo(
        () => (product?.variants || []).filter((v) => isVariantSelectable(v)),
        [product?.variants]
    );

    const matchedVariant: ProductVariantView | null = useMemo(() => {
        if (!hasAttributeSelector) return null;
        return findMatchingVariant(selectableVariants, attributeGroups, selectedAttributes);
    }, [hasAttributeSelector, selectableVariants, attributeGroups, selectedAttributes]);

    const missingAttributes = useMemo(() => {
        if (!hasAttributeSelector) return [];
        return getMissingRequiredAttributes(attributeGroups, selectedAttributes);
    }, [hasAttributeSelector, attributeGroups, selectedAttributes]);

    const requiresSelection = hasAttributeSelector && (missingAttributes.length > 0 || !matchedVariant);

    const selectionPrompt = useMemo(() => {
        if (!requiresSelection) return undefined;
        if (missingAttributes.length > 0) {
            const names = missingAttributes.map((a) => (isAr ? a.name_ar || a.name_en : a.name_en)).join(isAr ? " و " : ", ");
            return isAr ? `اختر ${names}` : `Select ${names}`;
        }
        return isAr ? "هذا الاختيار غير متاح" : "Combination Unavailable";
    }, [requiresSelection, missingAttributes, isAr]);

    // Resolved active product details (switches seamlessly to selected combination)
    const activePrice = matchedVariant ? matchedVariant.price : (product?.price ?? 0);
    const activeDiscount = matchedVariant ? (matchedVariant.discount ?? 0) : (product?.discount ?? 0);
    const activeEffectivePrice = Math.max(0, activePrice - activeDiscount);
    const activeStock = hasAttributeSelector
        ? (matchedVariant ? matchedVariant.stock : (product?.stock ?? 0))
        : (product?.stock ?? 0);
    const activeImage = (matchedVariant && matchedVariant.image) ? matchedVariant.image : (product?.image ?? "");
    const activeGallery = (matchedVariant && matchedVariant.gallery && matchedVariant.gallery.length > 0)
        ? matchedVariant.gallery
        : (product?.gallery || []);
    const activeDescription = (matchedVariant && matchedVariant.description)
        ? matchedVariant.description
        : (product?.description ?? "");
    const activeSku = matchedVariant?.sku || null;
    const activeVariantLabel = matchedVariant?.attribute_values?.length
        ? formatVariantLabel(matchedVariant.attribute_values, i18n.language)
        : (matchedVariant?.type || "");

    // Clamp quantity when switching to a combination with lower stock
    useEffect(() => {
        if (matchedVariant && quantity > Math.max(1, matchedVariant.stock)) {
            setQuantity(Math.max(1, matchedVariant.stock));
        }
    }, [matchedVariant, quantity]);

    // Cart payload reflecting the exact chosen combination
    const activeCartProduct = useMemo(() => {
        if (!product) return null;
        if (matchedVariant) {
            return {
                ...product,
                id: product.product_id,
                product_id: product.product_id,
                variant_id: matchedVariant.id,
                name: matchedVariant.name || product.name,
                price: matchedVariant.price,
                discount: matchedVariant.discount ?? 0,
                stock: matchedVariant.stock,
                image: matchedVariant.image || product.image || null,
                slug: matchedVariant.slug || product.slug || "",
                sku: matchedVariant.sku || null,
                variant_attributes: matchedVariant.attribute_values || null,
                variant_label: activeVariantLabel || null,
            };
        }
        return product;
    }, [product, matchedVariant, activeVariantLabel]);

    const handleSelectAttributeValue = (attributeId: number, valueId: number) => {
        setSelectedAttributes((prev) => {
            // Allow deselecting when clicking the already-selected chip
            if (prev[attributeId] === valueId) {
                const next = { ...prev };
                delete next[attributeId];
                return next;
            }
            return { ...prev, [attributeId]: valueId };
        });
    };

    // function
    const toggleSection = useCallback((id: String) => {
        setActiveSection(activeSection === id ? null : id);
    }, [activeSection]);

    // GA4 Track View Item
    useEffect(() => {
        if (product) {
            trackViewItem({
                item_id: matchedVariant?.id || product.variant_id || product.product_id,
                item_name: matchedVariant?.name || product.name,
                price: activeEffectivePrice,
                item_category: product.category_name || undefined
            });
        }
    }, [product, matchedVariant, activeEffectivePrice]);

    // Price range display when product has variants with varying prices and none is matched yet
    const priceRange = useMemo(() => {
        if (!hasAttributeSelector || matchedVariant || selectableVariants.length === 0) return null;
        const prices = selectableVariants.map((v) => Math.max(0, v.price - (v.discount ?? 0)));
        const minP = Math.min(...prices);
        const maxP = Math.max(...prices);
        return minP !== maxP ? { min: minP, max: maxP } : null;
    }, [hasAttributeSelector, matchedVariant, selectableVariants]);

    const materials = product?.materials?.filter((material) => material.material_type === 'Chemicals');
    if (!product) {
        return <div className="p-6 text-center text-red-600">{t('productNotFound')}</div>;
    }

    const sections = []
    if (activeDescription) {
        sections.push({ id: 'description', title: t('fullDescription'), content: activeDescription, icon: Info });
    }
    if (product.faq?.best_for.length ?? 0 > 0) {
        sections.push({ id: 'bestfor', title: t('bestFor'), content: product.faq?.best_for, icon: ShoppingBag });
    }
    if (product.faq?.precautions.length ?? 0 > 0) {
        sections.push({ id: 'precautions', title: t('precautions'), content: product.faq?.precautions, icon: Minus });
    }

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
            className={`flex flex-col items-center w-full bg-white`}>
            <div
                className={`lg:flex lg:space-x-16 px-6 p-10 max-w-7xl w-full`}>
                <motion.div
                    initial={{ x: -50, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ delay: 0.2, duration: 0.5 }}
                    className="lg:w-1/2 flex flex-col items-center mb-6 lg:mb-0 p-4"
                >
                    <div className="w-full max-w-md h-96 relative">
                        <ImageCarousel images={[activeImage, ...activeGallery].filter(Boolean)} />
                    </div>
                </motion.div>

                <motion.div
                    initial={{ x: 50, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ delay: 0.4, duration: 0.5 }}
                    className="lg:w-1/2 flex flex-col justify-start lg:pt-0 pt-8"
                >
                    <p className="text-sm font-semibold text-gray-500 uppercase mb-1">{product.category_name?.toUpperCase()}</p>
                    <h1 className="text-4xl lg:text-5xl font-semibold text-primary-900 mb-2 leading-tight font-cairo">
                        {matchedVariant?.name || product.name}
                    </h1>
                    {activeSku && (
                        <p className="text-xs font-mono text-gray-400 mb-1">
                            SKU: {activeSku}
                        </p>
                    )}
                    <p className="text-gray-700 font-cairo text-lg leading-relaxed">
                        {product.highlight}
                    </p>
                    <div className="mt-2 mb-4 flex items-center gap-2 flex-wrap">
                        {requiresSelection ? (
                            <span className="text-sm font-medium px-4 py-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1.5">
                                <AlertCircle size={14} />
                                {selectionPrompt}
                            </span>
                        ) : (
                            <span
                                className={`text-sm font-semibold px-4 py-1.5 rounded-full ${(activeStock ?? 0) === 0 ? 'bg-red-100 text-red-700' :
                                    (activeStock ?? 0) <= 3 ? 'bg-yellow-100 text-yellow-700' :
                                        'bg-green-50 text-green-700'
                                    }`}>
                                {(activeStock ?? 0) === 0 ? t('outOfStock') : (activeStock ?? 0) <= 3 ? `${t('only')} ${activeStock} ${t('leftInStock')}` : t('inStock')}
                            </span>
                        )}
                        {matchedVariant && activeVariantLabel && (
                            <span className="text-xs font-medium px-3 py-1 rounded-full bg-primary-50 text-primary-800 border border-primary-100 inline-flex items-center gap-1">
                                <CheckCircle size={12} />
                                {activeVariantLabel}
                            </span>
                        )}
                    </div>
                    <div className="mb-6 border-t border-b border-gray-200 py-4">
                        <div className="flex items-center gap-2">
                            <StarRating rating={product.avg_rating ?? 0} />
                            <span
                                className="text-lg font-semibold text-primary-600">{product.avg_rating?.toFixed(1) ?? 'N/A'}</span>
                            <span className="text-sm text-gray-500">
                                {`(${product.reviews?.length ?? 0} ${t('reviews')})`}
                            </span>
                        </div>
                    </div>

                    {/* Price Row */}
                    <div className="flex items-center justify-between mb-6 gap-4">
                        <div className="flex items-baseline gap-3 flex-wrap">
                            {priceRange ? (
                                <p className="text-3xl lg:text-4xl font-extrabold text-primary-900">
                                    {t("{{price, currency}}", { price: priceRange.min })} - {t("{{price, currency}}", { price: priceRange.max })}
                                </p>
                            ) : (
                                <>
                                    <p className="text-4xl font-extrabold text-primary-900">
                                        {t("{{price, currency}}", { price: activeEffectivePrice * quantity })}
                                    </p>
                                    {activeDiscount > 0 && (
                                        <p className="text-lg text-gray-400 line-through">
                                            {t("{{price, currency}}", { price: activePrice * quantity })}
                                        </p>
                                    )}
                                </>
                            )}
                            <WishlistButton
                                productId={product.product_id}
                                variantId={matchedVariant?.id || product.variant_id || null}
                                size={28}
                            />
                        </div>
                    </div>

                    {/* Multi-Attribute Variant Selector */}
                    {hasAttributeSelector && (
                        <div className="space-y-4 mb-8 bg-gray-50/70 border border-gray-200 rounded-2xl p-4">
                            {attributeGroups.map((group) => {
                                const selectedValId = selectedAttributes[group.attribute_id];
                                const groupLabel = isAr ? (group.name_ar || group.name_en) : group.name_en;
                                const selectedValObj = group.values.find((v) => v.id === selectedValId);

                                return (
                                    <div key={group.attribute_id} className="space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-gray-800 uppercase tracking-wide">
                                                {groupLabel}
                                                {group.is_required && <span className="text-red-500 ml-0.5">*</span>}
                                            </span>
                                            {selectedValObj ? (
                                                <span className="text-primary-700 font-semibold">
                                                    {isAr ? (selectedValObj.value_ar || selectedValObj.value_en) : selectedValObj.value_en}
                                                </span>
                                            ) : (
                                                <span className="text-amber-600 font-medium">
                                                    {isAr ? "يرجى الاختيار" : "Required"}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {group.values.map((val) => {
                                                const isSelected = selectedValId === val.id;
                                                // Compute validity against all OTHER currently selected attributes
                                                const otherSelections = { ...selectedAttributes };
                                                delete otherSelections[group.attribute_id];
                                                const status = getAttributeValueAvailability(
                                                    selectableVariants,
                                                    otherSelections,
                                                    group.attribute_id,
                                                    val.id
                                                );
                                                const isUnavailable = status === "unavailable";
                                                const isOutOfStock = status === "out_of_stock";

                                                return (
                                                    <button
                                                        key={val.id}
                                                        type="button"
                                                        disabled={isUnavailable}
                                                        onClick={() => handleSelectAttributeValue(group.attribute_id, val.id)}
                                                        title={
                                                            isUnavailable
                                                                ? (isAr ? "غير متاح مع الاختيار الحالي" : "Not available with current selection")
                                                                : isOutOfStock
                                                                    ? (isAr ? "نفدت الكمية" : "Out of stock")
                                                                    : undefined
                                                        }
                                                        className={`px-4 py-2 rounded-full text-xs font-medium border transition-all duration-200 ${
                                                            isSelected
                                                                ? "bg-primary-900 text-white border-primary-900 shadow-md scale-[1.02]"
                                                                : isUnavailable
                                                                    ? "bg-gray-100 text-gray-300 border-gray-200 line-through cursor-not-allowed"
                                                                    : isOutOfStock
                                                                        ? "bg-white text-gray-400 border-dashed border-gray-300 hover:border-gray-400 cursor-pointer"
                                                                        : "bg-white text-gray-700 border-gray-300 hover:border-primary-600 hover:bg-primary-50/40 cursor-pointer"
                                                        }`}
                                                    >
                                                        <span>{isAr ? (val.value_ar || val.value_en) : val.value_en}</span>
                                                        {isOutOfStock && !isUnavailable && (
                                                            <span className="ml-1.5 text-[10px] opacity-75">
                                                                ({isAr ? "نفد" : "OOS"})
                                                            </span>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {/* Legacy single-attribute link fallback (when migration hasn't run yet) */}
                    {hasLegacyVariantLinks && (
                        <div className="grid grid-cols-2 gap-2 w-full mb-8">
                            {product.variants?.map(variant => (
                                <Link
                                    aria-disabled={variant.slug === product.slug}
                                    key={variant.id}
                                    href={`/products/${variant.slug}`}
                                    className="w-full"
                                >
                                    <div
                                        className={`text-center text-xs font-medium px-4 py-2 rounded-full transition duration-200 ease-in-out cursor-pointer ${variant.slug === product.slug ? 'bg-primary-900 text-white shadow-md' : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'}`}>
                                        {variant.type}
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-col gap-4 mb-8">
                        <AddToCartButton
                            product={activeCartProduct || product}
                            quantity={quantity}
                            disabledOverride={requiresSelection}
                            disabledLabel={selectionPrompt}
                        />
                        {!requiresSelection && activeStock > 0 && (
                            <BuyNowButton
                                product={activeCartProduct || product}
                                quantity={quantity}
                            />
                        )}
                        {requiresSelection && isMultiAttribute && (
                            <p className="text-xs text-center text-amber-700">
                                {isAr
                                    ? "يرجى تحديد جميع الخيارات المطلوبة قبل الإضافة للسلة."
                                    : "Please select all required options before adding to your cart."}
                            </p>
                        )}
                    </div>

                    {/* Collapsible Sections (Features) */}
                    <div
                        className="divide-y divide-gray-200 border-t border-b border-gray-200"> {/* Added top and bottom borders */}
                        {sections.map(section => (
                            <CollapsibleSection
                                key={section.id}
                                id={section.id}
                                title={section.title}
                                content={section.content}
                                icon={section.icon}
                                isOpen={activeSection === section.id}
                                className={`${activeSection === section.id ? 'pb-5' : ''}`}
                                onToggleAction={toggleSection}
                            // iconColor="text-primary-800" // Styling for icons
                            // titleClass="font-semibold text-primary-800 uppercase text-sm tracking-widest" // Styling for titles
                            />
                        ))}
                    </div>

                    {/* Stock Info - Moved to a less prominent location */}


                </motion.div>
            </div>

            {/* Reviews Section - Dark Background */}
            <div
                className='w-full h-full py-16 bg-primary-600 text-white flex-col items-center justify-center'> {/* Used primary-950 and white text */}
                <h2 className="font-bold text-center text-4xl mb-10">
                    {t('reviews').toUpperCase()}
                </h2>
                <div className="w-full mx-auto px-6">
                    <ReviewsSlider product={product} />
                </div>
            </div>

            {/* Similar Products Section */}
            {similarProducts.length > 0 && (
                <div className="w-full py-10 bg-gray-50 flex flex-col ">
                    <h2 className="font-bold text-start text-3xl mb-8 text-primary-900 mx-15">
                        {t('youMightAlsoLike')}
                    </h2>
                    <div className="w-full px-10 scrollbar-hide">
                        <SimilarProductsScroll products={similarProducts} />
                    </div>
                </div>
            )}

            {/* Fixed Bottom Bar - Made it wider and changed background */}
            <div className="w-full fixed bottom-0 left-0 bg-white border-t border-gray-200 shadow-xl z-20">
                <div className={"flex items-center justify-between text-gray-700 px-5 py-4 w-full"}>

                    <div className="flex items-center gap-5 flex-row">
                        <span className="text-lg font-medium hidden sm:block">{t('quantity')}:</span>
                        <Counter
                            quantity={quantity}
                            onIncrease={() => setQuantity(q => Math.min(q + 1, Math.max(1, activeStock ?? 1)))}
                            onDecrease={() => setQuantity(q => Math.max(q - 1, 1))}
                        />
                    </div>

                    <div className="flex gap-4 sm:w-1/2 w-3/4 ml-2">
                        <AddToCartButton
                            product={activeCartProduct || product}
                            quantity={quantity}
                            disabledOverride={requiresSelection}
                            disabledLabel={selectionPrompt}
                        />
                        {!requiresSelection && activeStock > 0 && <BuyNowButton
                            product={activeCartProduct || product}
                            quantity={quantity}
                        />}
                    </div>
                </div>
            </div>
        </motion.div>
    );
}

function ProductDetailSkeleton() {
    return (
        <div className="flex flex-col items-center px-6 p-10 w-full bg-white font-sans animate-pulse">
            <div className="lg:flex lg:space-x-16 max-w-7xl w-full">
                {/* Image Section Skeleton */}
                <div className="lg:w-1/2 flex flex-col items-center mb-6 lg:mb-0 p-4">
                    <Skeleton variant="rounded" width="100%" height={384} className="max-w-md" />
                </div>

                {/* Details Section Skeleton */}
                <div className="lg:w-1/2 flex flex-col justify-start pt-4 lg:pt-0">
                    <Skeleton variant="text" width="20%" height={20} className="mb-2" /> {/* For PERFUME label */}
                    <Skeleton variant="text" width="80%" height={60} />
                    <Skeleton variant="text" width="60%" height={20}
                        className="my-2" /> {/* For highlight/short description */}

                    {/* Price and Variants Skeleton */}
                    <div className="flex items-center justify-between py-4 mb-8 border-t border-b border-gray-200">
                        <Skeleton variant="text" width="30%" height={50} />
                        <div className="flex gap-2">
                            <Skeleton variant="rounded" width={80} height={30} />
                            <Skeleton variant="rounded" width={80} height={30} />
                        </div>
                    </div>

                    {/* Action Buttons Skeleton */}
                    <div className="flex flex-col sm:flex-row gap-4 mb-8">
                        <Skeleton variant="rounded" width="100%" height={56} />
                        <Skeleton variant="rounded" width="100%" height={56} />
                    </div>

                    {/* Collapsible Sections Skeleton */}
                    <div className="divide-y divide-gray-200 border-t border-b border-gray-200">
                        {[...Array(4)].map((_, i) => (
                            <div key={i} className="py-4">
                                <Skeleton variant="text" width="60%" height={24} />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Fixed Bottom Bar Skeleton */}
            <div className="w-full fixed bottom-0 left-0 bg-white border-t border-gray-200 shadow-xl z-20">
                <div className="flex items-center justify-center py-4 max-w-7xl mx-auto">
                    <Skeleton variant="text" width="10%" height={24} className="mr-10 hidden sm:block" />
                    <Skeleton variant="rounded" width={100} height={40} />
                    <div className="flex gap-4 ml-10">
                        <Skeleton variant="rounded" width={150} height={48} />
                        <Skeleton variant="rounded" width={150} height={48} />
                    </div>
                </div>
            </div>
        </div>
    );
}