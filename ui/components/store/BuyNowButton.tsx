"use client";

import { useRouter } from 'next/navigation';
import { useCart } from '@/ui/providers/CartProvider';
import { useState } from 'react';
import { ProductView } from '@/domain/entities/views/shop/productView';
import { ProductDetailView } from '@/domain/entities/views/shop/productDetailView';
import { useTranslation } from 'react-i18next';
import { Spinner } from '../Spinner';

export default function BuyNowButton({
    product,
    quantity,
    className,
    disabledOverride = false,
    disabledLabel,
}: {
    product: ProductView | ProductDetailView | any;
    quantity: number;
    className?: string;
    disabledOverride?: boolean;
    disabledLabel?: string;
}) {
    const router = useRouter();
    const { addToCart } = useCart();
    const [loading, setLoading] = useState(false);
    const { t } = useTranslation();
    const isOutOfStock = product.stock === 0 || product.stock == null;
    const isDisabled = disabledOverride || isOutOfStock;
    const handleBuyNow = async () => {
        if (isDisabled) return;
        setLoading(true);
        await addToCart(product, quantity);
        router.push('/cart');
        setLoading(false);
    };

    return (
        <button
            onClick={isDisabled ? undefined : handleBuyNow}
            className={`w-full py-2.5 rounded-lg shadow-md flex items-center justify-center transition-colors duration-300 text-xs sm:text-sm font-medium ${className}
      ${loading || isDisabled ? "bg-gray-400 text-gray-200 cursor-not-allowed" : "bg-primary-700 text-primary-50 hover:bg-primary-200 hover:text-primary-700 cursor-pointer"}
      disabled:opacity-50`}
            disabled={isDisabled}
        >
            {loading ? <Spinner size="sm" color="text-white" /> : (disabledOverride && disabledLabel ? disabledLabel : t("BuyNow"))}
        </button>
    );
}