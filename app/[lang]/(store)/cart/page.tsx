"use client";
import { ArrowRightIcon, Handbag, Trash2Icon, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useEffect } from "react";
import { useCart } from "@/ui/providers/CartProvider";
import { Tooltip } from "flowbite-react";
import Counter from "@/ui/components/store/Counter";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useState } from "react";
import { Spinner } from "@/ui/components/Spinner";
import {
    EXCLUSIVE_PROMO_MESSAGE,
    computeCartSubtotal,
    hasExclusivePromo,
} from "@/lib/utils/promoCalculations";

export default function CartPage() {
    const router = useRouter();
    const { t } = useTranslation();
    const { cart, removeFromCart, clearCart, updateQuantity } = useCart();

    const products = cart.items;
    const isExclusiveActive = hasExclusivePromo(cart.promoCodes);



    // --- RENDER LOGIC ---


    // Loading state is now handled by CartProvider's global loading if needed,
    // or we can skip it since cart is loaded from local storage quickly.
    // If we want to show loading during initial sync, we can use useCart().loading
    // But usually rendering the cart immediately is fine.

    if (cart.items.length === 0) {
        return (
            <div
                className="flex flex-col items-center justify-center min-h-screen bg-white p-8 text-center transition-colors duration-300 ">
                <Handbag className="h-20 w-20 text-primary-200 mb-6" />
                <h1 className="text-4xl font-extrabold text-slate-900 mb-2">
                    {t("emptyCart")}
                </h1>
                <p className="text-lg text-slate-600 mb-8 max-w-sm">
                    {t("startAdding")}
                </p>
                <button
                    className="flex items-center space-x-2 px-8 py-4 hover:bg-primary-50 hover:text-primary-700 transition-colors cursor-pointer bg-primary-800 text-primary-50 font-semibold rounded-full shadow-lg duration-300"
                    onClick={() => {
                        router.push("/products");
                    }}
                >
                    <ArrowRightIcon className="h-5 w-5" />
                    <span>{t("shopNow")}</span>
                </button>
            </div>
        );
    }
    return (
        <div className="bg-gray-100 min-h-screen py-16 antialiased text-slate-900 transition-colors duration-300">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="lg:grid lg:grid-cols-3 lg:gap-12">
                    {/* Cart Items Section */}
                    <div className="lg:col-span-2 space-y-6">
                        {products.map((item) => (
                            <CartItemRow
                                key={item.slug}
                                item={item}
                                updateQuantity={updateQuantity}
                                removeFromCart={removeFromCart}
                                t={t}
                            />
                        ))}
                    </div>

                    {/* Order Summary Section */}
                    <div className="mt-12 lg:mt-0 lg:col-span-1">
                        <div className="bg-white rounded-3xl shadow-xl p-8 lg:sticky lg:top-8 border border-slate-100 ">
                            <h2 className="text-2xl font-bold mb-6 border-b border-slate-200 pb-4">
                                {t("subtotal")}
                            </h2>
                            <div className="flex justify-between items-center text-slate-700 mb-4">
                                <span className="text-lg">{t("subtotal")}</span>
                                <span className="text-lg font-semibold text-slate-900">
                                    {t("{{price, currency}}", { price: computeCartSubtotal(cart.items, isExclusiveActive) })}
                                </span>
                            </div>
                            {isExclusiveActive && (
                                <div className="mb-4 p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 font-medium">
                                    {t("exclusivePromoAppliedMessage") || EXCLUSIVE_PROMO_MESSAGE}
                                </div>
                            )}
                            <p className="text-sm text-slate-500 mb-6 flex">{t("checkoutInfo")}</p>
                            <button
                                className=" w-full cursor-pointer py-4 bg-primary-800 text-primary-50 font-bold rounded-full text-lg shadow-lg hover:bg-primary-50 hover:text-primary-700 transition-colors duration-300"
                                onClick={() => {
                                    router.push("/checkout");
                                }}
                            >
                                {t("proceedToCheckout")}
                            </button>
                        </div>
                    </div>
                    <button
                        className=" w-15 h-15 cursor-pointer m-5 bg-gray-400 text-primary-50 rounded-full text-lg shadow-lg"
                        onClick={() => clearCart()}
                    >
                        <center>
                            <Trash2Icon></Trash2Icon>
                        </center>
                    </button>
                </div>
            </div>
        </div>
    );
}

function CartItemRow({ item, updateQuantity, removeFromCart, t }: { item: any, updateQuantity: any, removeFromCart: any, t: any }) {
    const { i18n } = useTranslation();
    const isAr = i18n.language === 'ar';
    const [updating, setUpdating] = useState(false);

    const handleUpdate = async (newQty: number) => {
        setUpdating(true);
        await updateQuantity(item, newQty);
        setUpdating(false);
    };

    const handleRemove = async () => {
        setUpdating(true);
        await removeFromCart(item);
        setUpdating(false);
    };

    return (
        <div className={`bg-white rounded-3xl shadow-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between transform transition-all duration-300 hover:scale-[1.01] hover:shadow-2xl border border-slate-100 ${updating ? 'opacity-70 pointer-events-none' : ''}`}>
            <div className="flex items-center gap-6 w-full">
                <div className="flex-shrink-0 relative w-24 h-24 rounded-2xl overflow-hidden shadow-inner">
                    <Image
                        src={item.image || "https://placehold.co/100x100/E2E8F0/FFF?text=No+Image"}
                        alt={item.name}
                        className="w-full h-full object-cover"
                        fill={true}
                        sizes="(max-width: 640px) 100px, 150px"
                    />
                    {updating && (
                        <div className="absolute inset-0 bg-white/50 flex items-center justify-center z-10">
                            <Spinner size="sm" />
                        </div>
                    )}
                </div>
                <div className="flex-grow">
                    {(() => {
                        const isBundle = item.slug?.startsWith('bundle-') || item.product_type === 'bundle';
                        const bundleBaseName = isBundle
                            ? (item.name?.replace(/\s*\([^)]+\)$/, '').trim() || item.name)
                            : item.name;

                        return (
                            <>
                                <div className="flex items-center gap-2 flex-wrap mb-2">
                                    <h3 className="text-lg text-primary-950 font-semibold">
                                        {isBundle ? `🎁 ${bundleBaseName}` : item.name}
                                    </h3>
                                    {isBundle && (
                                        <span className="px-2 py-0.5 text-xs font-bold uppercase bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md">
                                            Bundle
                                        </span>
                                    )}
                                </div>

                                {/* Multi-attribute selection badges for regular variant products */}
                                {!isBundle && ((item.variant_attributes && item.variant_attributes.length > 0) || item.sku) && (
                                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                                        {(item.variant_attributes || []).map((av: any) => (
                                            <span
                                                key={`${av.attribute_id}-${av.value_id}`}
                                                className="px-2 py-0.5 text-[11px] font-medium bg-primary-50 text-primary-800 border border-primary-100 rounded-full"
                                            >
                                                {isAr
                                                    ? `${av.attribute_name_ar || av.attribute_name_en}: ${av.value_ar || av.value_en}`
                                                    : `${av.attribute_name_en}: ${av.value_en}`}
                                            </span>
                                        ))}
                                        {item.sku && (
                                            <span className="px-1.5 py-0.5 text-[10px] font-mono bg-gray-100 text-gray-500 rounded">
                                                SKU: {item.sku}
                                            </span>
                                        )}
                                    </div>
                                )}

                                {(() => {
                                    let variantsList: { name: string; price?: number }[] = [];
                                    if (item.selected_variants && Object.keys(item.selected_variants).length > 0) {
                                        variantsList = Object.values(item.selected_variants);
                                    } else if (item.name && item.name.includes('(')) {
                                        const matchInParen = item.name.match(/\(([^)]+)\)/);
                                        if (matchInParen && matchInParen[1].includes('+')) {
                                            const parts = matchInParen[1].split('+').map((s: string) => s.trim());
                                            variantsList = parts.map((p: string) => ({ name: p }));
                                        }
                                    }

                                    if (variantsList.length === 0) return null;

                                    return (
                                        <div className="text-xs text-primary-800 bg-emerald-50/50 border border-emerald-100 p-2.5 rounded-xl mb-3 block font-medium w-full max-w-md">
                                            {variantsList.map((details: any, idx: number) => (
                                                <div key={idx} className="flex items-center justify-between gap-4 leading-relaxed py-0.5">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span className="text-emerald-600 font-bold flex-shrink-0">•</span>
                                                        <span className="truncate">{details.name}</span>
                                                    </div>
                                                    {details.price && details.price > 0 && (
                                                        <span className="text-gray-500 font-semibold font-mono flex-shrink-0">
                                                            {t("{{price, currency}}", { price: details.price })}
                                                        </span>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })()}
                            </>
                        );
                    })()}

                    <div className="mt-2">
                        <Counter
                            quantity={item.quantity}
                            onIncrease={() => handleUpdate(item.quantity + 1)}
                            onDecrease={() => handleUpdate(item.quantity - 1)}
                        />
                    </div>
                </div>
            </div>
            <div className="flex items-center gap-6 mt-4 sm:mt-0 sm:ml-auto">
                {item.original_price || item.discount ? (
                    <div className="flex flex-col items-end gap-1">
                        <p className="text-sm text-gray-400 line-through">
                            {t("{{price, currency}}", { price: item.quantity * (item.original_price || item.price) })}
                        </p>
                        <p className="text-xl text-primary-900 w-28 text-right font-semibold">
                            {t("{{price, currency}}", { price: item.quantity * ((item.price || 0) - (item.discount || 0)) })}
                        </p>
                    </div>
                ) : (
                    <p className="text-xl text-primary-900 w-28 text-right font-semibold">
                        {t("{{price, currency}}", { price: item.quantity * (item.price || 0) })}
                    </p>
                )}
                <Tooltip content="Remove" animation="duration-500" placement={`bottom`}>
                    <button
                        onClick={handleRemove}
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors duration-300"
                        aria-label={t("remove")}
                    >
                        {updating ? <Spinner size="sm" color="text-red-500" /> : <X className="h-6 w-6 cursor-pointer" />}
                    </button>
                </Tooltip>
            </div>
        </div>
    );
}