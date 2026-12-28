"use client";
import { useState } from "react";
import { BadgeAlert, ShoppingCart } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCart } from "@/ui/providers/CartProvider";
import { ProductView } from "@/domain/entities/views/shop/productView";
import { ProductDetailView } from "@/domain/entities/views/shop/productDetailView";
import { Spinner } from "../Spinner";


export default function AddToCartButton({
    product,
    quantity,
    disabledOverride = false,
    disabledLabel,
}: Readonly<{
    product: ProductView | ProductDetailView | any;
    quantity: number;
    disabledOverride?: boolean;
    disabledLabel?: string;
}>) {
    const [loading, setLoading] = useState(false);
    const { t } = useTranslation();
    const { addToCart } = useCart();

    const isOutOfStock = product.stock === 0 || product.stock == null;
    const isDisabled = disabledOverride || isOutOfStock;

    const handleClick = async () => {
        if (isDisabled) return;
        try {
            setLoading(true);
            await addToCart(product, quantity);
        } catch (err) {
            console.error("Error adding to cart:", err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <button
            onClick={isDisabled ? undefined : handleClick}
            disabled={loading || isDisabled}
            className={` w-full py-2.5 px-1 rounded-lg shadow-md flex items-center justify-center transition-colors duration-300 text-xs sm:text-sm font-semibold align-text-top
      ${loading || isDisabled ? "bg-gray-400 text-gray-200 cursor-not-allowed" : " text-primary-900 border-1 border-primary-900 rounded-md cursor-pointer"}
      disabled:opacity-50`}
        >
            {loading ? <Spinner size="sm" color="text-white" /> :
                disabledOverride && disabledLabel ? disabledLabel :
                isOutOfStock ? t("outOfStock") :
                    <span className="flex items-center">
                        <ShoppingCart className="sm:w-4 sm:h-4 w-3 h-3 mx-1 -mt-1" />
                        {t("addToCart")}
                    </span>
            }
        </button>
    );
}
