"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { updatePromoCodeAction } from "@/ui/hooks/admin/promo-codes";
import { ProductAdminView } from "@/domain/entities/views/admin/productAdminView";
import { ProfileView } from "@/domain/entities/views/shop/profileView";
import { Save, ArrowLeft, Check, Search, Users, Calendar, Store, Lock } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { PromoCode } from "@/domain/entities/database/promoCode";
import { motion } from "framer-motion";
import { Bazaar } from "@/domain/entities/database/bazaar";

interface EditPromoCodeFormProps {
    promoCode: PromoCode;
    products: ProductAdminView[];
    customers?: ProfileView[];
}

export default function EditPromoCodeForm({ promoCode, products, customers = [] }: EditPromoCodeFormProps) {
    const router = useRouter();
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { t, i18n } = useTranslation();

    // Initialize form state with existing promo code data
    const [code, setCode] = useState<string>(promoCode.code);
    const [isBogo, setIsBogo] = useState<boolean>(promoCode.is_bogo);
    const [percentageOff, setPercentageOff] = useState<number>(promoCode.percentage_off);
    const [freeShipping, setFreeShipping] = useState<boolean>(promoCode.free_shipping);
    const [bogoBuy, setBogoBuy] = useState<number>(promoCode.bogo_buy_count || 1);
    const [bogoGet, setBogoGet] = useState<number>(promoCode.bogo_get_count || 1);
    const [bogoDiscountPct, setBogoDiscountPct] = useState<number>(promoCode.bogo_discount_percentage ?? 100);
    const [allCart, setAllCart] = useState<boolean>(promoCode.all_cart);
    const [selectedProducts, setSelectedProducts] = useState<string[]>(promoCode.eligible_product_slugs || []);
    const [searchTerm, setSearchTerm] = useState<string>("");

    // Customer restriction state
    const [allCustomers, setAllCustomers] = useState<boolean>(!promoCode.eligible_customer_ids?.length);
    const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>(promoCode.eligible_customer_ids || []);
    const [customerSearchTerm, setCustomerSearchTerm] = useState<string>("");

    // Time validity state - convert UTC to local for display
    const toLocalDatetimeString = (isoString: string | undefined) => {
        if (!isoString) return "";
        const date = new Date(isoString);
        // Format as YYYY-MM-DDTHH:mm for datetime-local input
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        return `${year}-${month}-${day}T${hours}:${minutes}`;
    };
    const [validFrom, setValidFrom] = useState<string>(toLocalDatetimeString(promoCode.valid_from));
    const [validUntil, setValidUntil] = useState<string>(toLocalDatetimeString(promoCode.valid_until));
    // Usage & stacking state
    const [usageLimit, setUsageLimit] = useState<string>(promoCode.usage_limit?.toString() || "");
    const [stackingMode, setStackingMode] = useState<'additive' | 'sequential'>(promoCode.stacking_mode || 'additive');
    // New discount features - determine initial discount type from existing data
    const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>(
        (promoCode.amount_off && promoCode.amount_off > 0) ? 'fixed' : 'percentage'
    );
    const [amountOff, setAmountOff] = useState<string>(promoCode.amount_off ? promoCode.amount_off.toString() : "0");
    const [minOrderAmount, setMinOrderAmount] = useState<string>(promoCode.min_order_amount?.toString() || "");
    const [autoApply, setAutoApply] = useState<boolean>(promoCode.auto_apply || false);
    const [isExclusive, setIsExclusive] = useState<boolean>(promoCode.is_exclusive || false);
    // Bazaar restriction state
    const [bazaarOnly, setBazaarOnly] = useState<boolean>(promoCode.bazaar_only || false);
    const [bazaarIds, setBazaarIds] = useState<number[]>(
        promoCode.bazaar_ids?.length ? promoCode.bazaar_ids : (promoCode.bazaar_id ? [promoCode.bazaar_id] : [])
    );
    const [bazaarList, setBazaarList] = useState<Bazaar[]>([]);

    // Fetch bazaars on mount
    useEffect(() => {
        fetch('/api/admin/bazaars').then(r => r.json()).then(data => {
            if (Array.isArray(data)) setBazaarList(data);
        }).catch(console.error);
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);

        try {
            // Convert local datetime to ISO string for proper timezone handling
            const toISOString = (dateStr: string) => {
                if (!dateStr) return undefined;
                return new Date(dateStr).toISOString();
            };

            const result = await updatePromoCodeAction({
                id: promoCode.id,
                code,
                is_bogo: isBogo,
                percentage_off: isBogo ? 0 : (discountType === 'percentage' ? percentageOff : 0),
                amount_off: isBogo ? 0 : (discountType === 'fixed' ? amountOff : 0),
                bogo_buy_count: isBogo ? bogoBuy : 0,
                bogo_get_count: isBogo ? bogoGet : 0,
                bogo_discount_percentage: isBogo ? bogoDiscountPct : 100,
                all_cart: allCart,
                free_shipping: freeShipping,
                eligible_product_slugs: allCart ? [] : selectedProducts,
                eligible_customer_ids: allCustomers ? [] : selectedCustomerIds,
                valid_from: toISOString(validFrom),
                valid_until: toISOString(validUntil),
                usage_limit: usageLimit ? parseInt(usageLimit) : undefined,
                stacking_mode: stackingMode,
                min_order_amount: minOrderAmount ? parseFloat(minOrderAmount) : undefined,
                auto_apply: autoApply,
                is_exclusive: isExclusive,
                bazaar_only: bazaarOnly,
                bazaar_ids: bazaarOnly ? bazaarIds : [],
            } as PromoCode);

            if (result.success) {
                router.push("/admin/promo-codes");
                router.refresh();
            } else {
                alert(result.error || t("failedToUpdatePromo"));
            }
        } catch (error) {
            console.error("Failed to update promo code:", error);
            alert(t("failedToUpdatePromo"));
        } finally {
            setIsSubmitting(false);
        }
    };

    const toggleProduct = (slug: string) => {
        setSelectedProducts(prev =>
            prev.includes(slug)
                ? prev.filter(id => id !== slug)
                : [...prev, slug]
        );
    };

    const filteredProducts = products.filter(p =>
        p.name_en.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (p.categories || []).some(c =>
            c.name_en?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            c.name_ar?.toLowerCase().includes(searchTerm.toLowerCase())
        ) ||
        p.name_ar.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const toggleCustomer = (customerId: number) => {
        setSelectedCustomerIds(prev =>
            prev.includes(customerId)
                ? prev.filter(id => id !== customerId)
                : [...prev, customerId]
        );
    };

    const filteredCustomers = customers.filter(c =>
        c.name?.toLowerCase().includes(customerSearchTerm.toLowerCase()) ||
        c.email?.toLowerCase().includes(customerSearchTerm.toLowerCase()) ||
        c.phone?.some(p => p?.toLowerCase().includes(customerSearchTerm.toLowerCase()))
    );

    return (
        <motion.form
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleSubmit}
            className="max-w-4xl mx-auto space-y-6 pb-12"
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <Link
                        href="/admin/promo-codes"
                        className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                    >
                        <ArrowLeft className="h-5 w-5 text-gray-500" />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">{t("editPromoCode") || "Edit Promo Code"}</h1>
                        <p className="text-sm text-gray-500">{t("editPromoCodeDesc") || "Update promo code settings"}</p>
                    </div>
                </div>
                <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center px-6 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-50 font-medium"
                >
                    {isSubmitting ? (
                        <span className="flex items-center">
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent mr-2"></div>
                            {t("saving")}
                        </span>
                    ) : (
                        <span className="flex items-center">
                            <Save className="h-4 w-4 mx-2" />
                            {t("saveChanges") || "Save Changes"}
                        </span>
                    )}
                </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left Column - Main Settings */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Basic Info */}
                    <motion.div
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.1 }}
                        className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 space-y-4"
                    >
                        <h2 className="text-lg font-semibold text-gray-900 mb-4">{t("basicInformation")}</h2>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">{t("promoCodes")}</label>
                            <input
                                type="text"
                                required
                                value={code}
                                onChange={(e) => setCode(e.target.value.toUpperCase())}
                                placeholder={t("promoCodePlaceholder")}
                                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition-all uppercase font-mono tracking-wider"
                            />
                        </div>

                        <div className="pt-4 border-t border-gray-100">
                            <label className="flex items-center justify-between cursor-pointer group">
                                <div>
                                    <span className="block text-sm font-medium text-gray-900">{t("bogoOffer")}</span>
                                    <span className="block text-xs text-gray-500">{t("bogoDesc")}</span>
                                </div>
                                <div className="relative">
                                    <input
                                        type="checkbox"
                                        checked={isBogo}
                                        onChange={(e) => setIsBogo(e.target.checked)}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary-100 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary-600"></div>
                                </div>
                            </label>
                        </div>

                        {isBogo ? (
                            <div className="space-y-4 bg-purple-50 p-4 rounded-lg border border-purple-100">
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-purple-900 mb-1">{t("buyQuantity")}</label>
                                        <input
                                            type="text" inputMode="numeric" pattern="[0-9]*"
                                            min="1"
                                            value={bogoBuy}
                                            onChange={(e) => setBogoBuy(parseInt(e.target.value))}
                                            className="w-full px-3 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-purple-900 mb-1">{t("getQuantity")}</label>
                                        <input
                                            type="text" inputMode="numeric" pattern="[0-9]*"
                                            min="1"
                                            value={bogoGet}
                                            onChange={(e) => setBogoGet(parseInt(e.target.value))}
                                            className="w-full px-3 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent outline-none"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-purple-900 mb-1">
                                        {i18n.language === 'ar' ? 'نسبة الخصم علي المنتج الأرخص' : 'Discount % on cheapest item(s)'}
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            min="1"
                                            max="100"
                                            value={bogoDiscountPct}
                                            onChange={(e) => setBogoDiscountPct(Math.min(100, Math.max(1, parseInt(e.target.value) || 100)))}
                                            className="w-full px-3 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent outline-none pr-8"
                                        />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-purple-500 font-medium">%</span>
                                    </div>
                                    <p className="text-xs text-purple-600 mt-1">
                                        {i18n.language === 'ar' ? '100% = مجاني بالكامل، 50% = نص السعر' : '100% = fully free, 50% = half price'}
                                    </p>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {/* Discount Type Selector */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-2">{t("discountType") || "Discount Type"}</label>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setDiscountType('percentage')}
                                            className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-all ${discountType === 'percentage'
                                                ? 'bg-primary-100 border-primary-500 text-primary-700 font-medium'
                                                : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                                                }`}
                                        >
                                            {t("percentageDiscount") || "Percentage %"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDiscountType('fixed')}
                                            className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-all ${discountType === 'fixed'
                                                ? 'bg-primary-100 border-primary-500 text-primary-700 font-medium'
                                                : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                                                }`}
                                        >
                                            {t("fixedAmount") || "Fixed Amount (EGP)"}
                                        </button>
                                    </div>
                                </div>

                                {/* Percentage Input */}
                                {discountType === 'percentage' && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">{t("discountPercentage")}</label>
                                        <div className="relative">
                                            <input
                                                type="text" inputMode="numeric"
                                                value={percentageOff ?? "0"}
                                                onChange={(e) => setPercentageOff(parseFloat(e.target.value === '' ? "0" : e.target.value) ?? 0)}
                                                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none pr-8"
                                            />
                                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">%</span>
                                        </div>
                                    </div>
                                )}

                                {/* Fixed Amount Input */}
                                {discountType === 'fixed' && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">{t("discountAmount") || "Discount Amount"}</label>
                                        <div className="relative">
                                            <input
                                                type="text" inputMode="numeric"
                                                value={amountOff ?? "0"}
                                                onChange={(e) => setAmountOff(e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none pr-12"
                                            />
                                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">{t("egp") || "EGP"}</span>
                                        </div>
                                    </div>
                                )}

                                {/* Minimum Order Amount */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t("minOrderAmount") || "Minimum Order Amount"}</label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            min="0"
                                            value={minOrderAmount}
                                            onChange={(e) => setMinOrderAmount(e.target.value)}
                                            placeholder={t("noMinimum") || "No minimum"}
                                            className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none pr-12"
                                        />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">{t("egp") || "EGP"}</span>
                                    </div>
                                    <p className="text-xs text-gray-500 mt-1">{t("minOrderAmountDesc") || "Leave empty for no minimum purchase requirement"}</p>
                                </div>
                            </div>
                        )}

                        {/* Free Shipping Toggle */}
                        <div className="flex items-center gap-2">
                            {t("freeShipping")}
                            <button
                                type="button"
                                onClick={() => setFreeShipping(!freeShipping)}
                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${freeShipping ? 'bg-primary-600' : 'bg-gray-200'}`}
                            >
                                <span
                                    className={`${i18n.dir() === "rtl" ? freeShipping ? '-translate-x-1' : '-translate-x-6'
                                        : freeShipping ? 'translate-x-6' : 'translate-x-1'
                                        } inline-block h-4 w-4 transform rounded-full bg-white transition-transform`}
                                />
                            </button>
                        </div>

                        {/* Auto-Apply Toggle */}
                        <div className="pt-4 border-t border-gray-100">
                            <label className="flex items-center justify-between cursor-pointer group">
                                <div>
                                    <span className="block text-sm font-medium text-gray-900">{t("autoApply") || "Auto Apply"}</span>
                                    <span className="block text-xs text-gray-500">{t("autoApplyDesc") || "Automatically apply this discount at checkout without requiring a code"}</span>
                                </div>
                                <div className="relative">
                                    <input
                                        type="checkbox"
                                        checked={autoApply}
                                        onChange={(e) => setAutoApply(e.target.checked)}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary-100 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary-600"></div>
                                </div>
                            </label>
                        </div>

                        {/* Exclusive Promo Code Toggle */}
                        <div className="pt-4 border-t border-gray-100">
                            <label className="flex items-center justify-between cursor-pointer group gap-4">
                                <div>
                                    <span className="text-sm font-medium text-gray-900 flex items-center gap-2">
                                        <Lock className="w-4 h-4 text-indigo-600" />
                                        {i18n.language === 'ar' ? 'كود خصم حصري (Exclusive Promo Code)' : 'Exclusive Promo Code'}
                                    </span>
                                    <span className="block text-xs text-gray-500 mt-0.5">
                                        {i18n.language === 'ar'
                                            ? 'عند التفعيل، سيتم تطبيق هذا الكود بشكل حصري ولا يمكن دمجه مع أي خصومات أو عروض أخرى.'
                                            : 'When enabled, this promo code will be applied exclusively, and no other discounts or promotional offers can be combined with it.'}
                                    </span>
                                </div>
                                <div className="relative flex-shrink-0">
                                    <input
                                        type="checkbox"
                                        checked={isExclusive}
                                        onChange={(e) => setIsExclusive(e.target.checked)}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-100 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                                </div>
                            </label>
                        </div>

                        {/* Bazaar Only Toggle */}
                        <div className="pt-4 border-t border-gray-100">
                            <label className="flex items-center justify-between cursor-pointer group">
                                <div>
                                    <span className="block text-sm font-medium text-gray-900 flex items-center gap-2">
                                        <Store className="w-4 h-4 text-orange-600" />
                                        {i18n.language === 'ar' ? 'بازار فقط' : 'Bazaar Only'}
                                    </span>
                                    <span className="block text-xs text-gray-500">
                                        {i18n.language === 'ar' ? 'هذا الكود يعمل فقط في البازار ولن يظهر أونلاين' : 'This code only works in bazaar POS and won\'t appear online'}
                                    </span>
                                </div>
                                <div className="relative">
                                    <input
                                        type="checkbox"
                                        checked={bazaarOnly}
                                        onChange={(e) => setBazaarOnly(e.target.checked)}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-orange-100 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                                </div>
                            </label>
                            {bazaarOnly && (
                                <div className="mt-3">
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        {i18n.language === 'ar' ? 'اختر البازارات' : 'Select Bazaars'}
                                    </label>
                                    <div className="max-h-48 overflow-y-auto border border-gray-200 rounded-lg bg-white">
                                        {bazaarList.length === 0 && (
                                            <p className="text-sm text-gray-400 p-3 text-center">{i18n.language === 'ar' ? 'لا يوجد بازارات' : 'No bazaars found'}</p>
                                        )}
                                        {bazaarList.map(bz => (
                                            <label
                                                key={bz.id}
                                                className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-orange-50 transition-colors border-b border-gray-50 last:border-b-0 ${bazaarIds.includes(bz.id) ? 'bg-orange-50' : ''}`}
                                            >
                                                <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors flex-shrink-0 ${bazaarIds.includes(bz.id) ? 'bg-orange-500 border-orange-500' : 'border-gray-300 bg-white'}`}>
                                                    {bazaarIds.includes(bz.id) && <Check className="h-3 w-3 text-white" />}
                                                </div>
                                                <input
                                                    type="checkbox"
                                                    checked={bazaarIds.includes(bz.id)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setBazaarIds(prev => [...prev, bz.id]);
                                                        } else {
                                                            setBazaarIds(prev => prev.filter(id => id !== bz.id));
                                                        }
                                                    }}
                                                    className="sr-only"
                                                />
                                                <span className="text-sm text-gray-800">{bz.name} ({bz.location})</span>
                                            </label>
                                        ))}
                                    </div>
                                    <p className="text-xs text-gray-500 mt-1">
                                        {bazaarIds.length === 0
                                            ? (i18n.language === 'ar' ? 'لم يتم اختيار بازار — سيعمل على كل البازارات' : 'No bazaars selected — will work on all bazaars')
                                            : (i18n.language === 'ar' ? `${bazaarIds.length} بازار محدد` : `${bazaarIds.length} bazaar(s) selected`)}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Time Validity Section */}
                        <div className="pt-4 border-t border-gray-100">
                            <h3 className="text-sm font-medium text-gray-900 mb-3 flex items-center gap-2">
                                <Calendar className="h-4 w-4 text-primary-600" />
                                {t("timeValidity") || "Time Validity (Optional)"}
                            </h3>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t("validFrom") || "Valid From"}</label>
                                    <input
                                        type="datetime-local"
                                        value={validFrom}
                                        onChange={(e) => setValidFrom(e.target.value)}
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t("validUntil") || "Valid Until"}</label>
                                    <input
                                        type="datetime-local"
                                        value={validUntil}
                                        onChange={(e) => setValidUntil(e.target.value)}
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none text-sm"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Usage Limit & Stacking Mode Section */}
                        <div className="pt-4 border-t border-gray-100">
                            <h3 className="text-sm font-medium text-gray-900 mb-3">{t("usageSettings") || "Usage Settings"}</h3>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t("usageLimit") || "Usage Limit"}</label>
                                    <input
                                        type="number"
                                        min="1"
                                        value={usageLimit}
                                        onChange={(e) => setUsageLimit(e.target.value)}
                                        placeholder="∞"
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none text-sm"
                                    />
                                    <p className="text-xs text-gray-500 mt-1">
                                        {promoCode.usage_count !== undefined && `Used ${promoCode.usage_count} times. `}
                                        {t("usageLimitDesc") || "Leave empty for unlimited"}
                                    </p>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t("stackingMode") || "Stacking Mode"}</label>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setStackingMode('additive')}
                                            className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-all ${stackingMode === 'additive'
                                                ? 'bg-primary-100 border-primary-500 text-primary-700 font-medium'
                                                : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                                                }`}
                                        >
                                            {t("additive") || "Additive"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setStackingMode('sequential')}
                                            className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-all ${stackingMode === 'sequential'
                                                ? 'bg-primary-100 border-primary-500 text-primary-700 font-medium'
                                                : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                                                }`}
                                        >
                                            {t("sequential") || "Sequential"}
                                        </button>
                                    </div>
                                    <p className="text-xs text-gray-500 mt-1">{stackingMode === 'additive' ? (t("additiveDesc") || "10%+20%=30%") : (t("sequentialDesc") || "Applied one after another")}</p>
                                </div>
                            </div>
                        </div>
                    </motion.div>

                    {/* Scope Selection */}
                    <motion.div
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.2 }}
                        className="bg-white p-6 rounded-xl shadow-sm border border-gray-100"
                    >
                        <h2 className="text-lg font-semibold text-gray-900 mb-4">{t("applicability")}</h2>

                        <div className="space-y-3">
                            <label className={`flex items-center p-4 border rounded-lg cursor-pointer transition-all ${allCart ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500' : 'border-gray-200 hover:border-gray-300'}`}>
                                <input
                                    type="radio"
                                    name="scope"
                                    checked={allCart}
                                    onChange={() => setAllCart(true)}
                                    className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300"
                                />
                                <div className="ml-3">
                                    <span className="block text-sm font-medium text-gray-900">{t("entireCart")}</span>
                                    <span className="block text-xs text-gray-500">{t("entireCartDesc")}</span>
                                </div>
                            </label>

                            <label className={`flex items-center p-4 border rounded-lg cursor-pointer transition-all ${!allCart ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500' : 'border-gray-200 hover:border-gray-300'}`}>
                                <input
                                    type="radio"
                                    name="scope"
                                    checked={!allCart}
                                    onChange={() => setAllCart(false)}
                                    className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300"
                                />
                                <div className="ml-3">
                                    <span className="block text-sm font-medium text-gray-900">{t("specificItems")}</span>
                                    <span className="block text-xs text-gray-500">{t("specificItemsDesc")}</span>
                                </div>
                            </label>
                        </div>
                    </motion.div>

                    {/* Customer Restriction Section */}
                    <motion.div
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.25 }}
                        className="bg-white p-6 rounded-xl shadow-sm border border-gray-100"
                    >
                        <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2">
                            <Users className="w-5 h-5 text-primary-600" />
                            {t("customerRestriction") || "Customer Restriction"}
                        </h2>

                        <div className="space-y-3">
                            <label className={`flex items-center p-4 border rounded-lg cursor-pointer transition-all ${allCustomers ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500' : 'border-gray-200 hover:border-gray-300'}`}>
                                <input
                                    type="radio"
                                    name="customerScope"
                                    checked={allCustomers}
                                    onChange={() => setAllCustomers(true)}
                                    className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300"
                                />
                                <div className="ml-3">
                                    <span className="block text-sm font-medium text-gray-900">{t("allCustomers") || "All Customers"}</span>
                                    <span className="block text-xs text-gray-500">{t("allCustomersDesc") || "Any customer can use this promo code"}</span>
                                </div>
                            </label>

                            <label className={`flex items-center p-4 border rounded-lg cursor-pointer transition-all ${!allCustomers ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500' : 'border-gray-200 hover:border-gray-300'}`}>
                                <input
                                    type="radio"
                                    name="customerScope"
                                    checked={!allCustomers}
                                    onChange={() => setAllCustomers(false)}
                                    className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300"
                                />
                                <div className="ml-3">
                                    <span className="block text-sm font-medium text-gray-900">{t("specificCustomers") || "Specific Customers"}</span>
                                    <span className="block text-xs text-gray-500">{t("specificCustomersDesc") || "Only selected customers can use this code"}</span>
                                </div>
                            </label>
                        </div>
                    </motion.div>
                </div>

                {/* Right Column - Selection Panels */}
                {(!allCart || !allCustomers) && (
                    <div className="lg:col-span-1 space-y-6">
                        {/* Product Selection Panel */}
                        {!allCart && (
                            <motion.div
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.3 }}
                                className="bg-white rounded-xl shadow-sm border border-gray-100 flex flex-col h-[400px]"
                            >
                                <div className="p-4 border-b border-gray-100">
                                    <h3 className="font-semibold text-gray-900 mb-2">{t("selectProducts")}</h3>
                                    <div className="relative">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        <input
                                            type="text"
                                            placeholder={t("searchProducts")}
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
                                        />
                                    </div>
                                </div>

                                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                                    {filteredProducts.map(product => (
                                        <div
                                            key={product.variant_id ?? product.product_id}
                                            onClick={() => toggleProduct(product.slug)}
                                            className={`flex items-center p-2 rounded-lg cursor-pointer text-sm ${selectedProducts.includes(product.slug) ? 'bg-primary-50 text-primary-900' : 'hover:bg-gray-50 text-gray-700'}`}
                                        >
                                            <div className={`w-4 h-4 rounded border flex items-center justify-center mr-3 transition-colors ${selectedProducts.includes(product.slug) ? 'bg-primary-600 border-primary-600' : 'border-gray-300 bg-white'}`}>
                                                {selectedProducts.includes(product.slug) && <Check className="h-3 w-3 text-white" />}
                                            </div>
                                            <span className="font-medium">{i18n.language === 'ar' ? product.name_ar : product.name_en}</span>
                                        </div>
                                    ))}
                                </div>

                                <div className="p-4 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                                    {t("productsSelected", { count: selectedProducts.length })}
                                </div>
                            </motion.div>
                        )}

                        {/* Customer Selection Panel */}
                        {!allCustomers && (
                            <motion.div
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.35 }}
                                className="bg-white rounded-xl shadow-sm border border-gray-100 flex flex-col h-[400px]"
                            >
                                <div className="p-4 border-b border-gray-100">
                                    <h3 className="font-semibold text-gray-900 mb-2">{t("selectCustomers") || "Select Customers"}</h3>
                                    <div className="relative">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        <input
                                            type="text"
                                            placeholder={t("searchCustomers") || "Search customers..."}
                                            value={customerSearchTerm}
                                            onChange={(e) => setCustomerSearchTerm(e.target.value)}
                                            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
                                        />
                                    </div>
                                </div>

                                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                                    {filteredCustomers.map(customer => (
                                        <div
                                            key={customer.id}
                                            onClick={() => toggleCustomer(customer.id)}
                                            className={`flex items-center p-2 rounded-lg cursor-pointer text-sm ${selectedCustomerIds.includes(customer.id) ? 'bg-primary-50 text-primary-900' : 'hover:bg-gray-50 text-gray-700'}`}
                                        >
                                            <div className={`w-4 h-4 rounded border flex items-center justify-center mr-3 transition-colors ${selectedCustomerIds.includes(customer.id) ? 'bg-primary-600 border-primary-600' : 'border-gray-300 bg-white'}`}>
                                                {selectedCustomerIds.includes(customer.id) && <Check className="h-3 w-3 text-white" />}
                                            </div>
                                            <div className="flex-1">
                                                <span className="font-medium block">{customer.name || "Unknown"}</span>
                                                <span className="text-xs text-gray-500">{customer.email || customer.phone?.[0] || "-"}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="p-4 border-t border-gray-100 bg-gray-50 text-xs text-gray-500">
                                    {t("customersSelected", { count: selectedCustomerIds.length }) || `${selectedCustomerIds.length} customers selected`}
                                </div>
                            </motion.div>
                        )}
                    </div>
                )}
            </div>
        </motion.form>
    );
}
