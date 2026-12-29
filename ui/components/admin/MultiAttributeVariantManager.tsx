"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import Link from "next/link";
import {
    Plus,
    Sparkles,
    Trash2,
    AlertTriangle,
    ExternalLink,
    Check,
    Layers,
    Hash,
} from "lucide-react";
import type {
    VariantAttribute,
    ProductVariantAttribute,
    VariantAttributeAssignment,
} from "@/domain/entities/database/variantAttribute";
import type { ProductVariantAdminView } from "@/domain/entities/views/admin/productAdminView";
import {
    buildCombinationKey,
    formatVariantLabel,
    generateCartesianCombinations,
    generateVariantSku,
    slugifyVariantSegment,
} from "@/lib/utils/variantCombinations";

interface MultiAttributeVariantManagerProps {
    productNameEn: string;
    productNameAr: string;
    productSlug: string;
    defaultImage?: string;
    defaultPrice: number;
    defaultStock: number;
    assignedAttributes: ProductVariantAttribute[];
    onAssignedAttributesChange: (attrs: ProductVariantAttribute[]) => void;
    variants: ProductVariantAdminView[];
    onVariantsChange: (variants: ProductVariantAdminView[]) => void;
}

export function MultiAttributeVariantManager({
    productNameEn,
    productNameAr,
    productSlug,
    defaultImage = "",
    defaultPrice,
    defaultStock,
    assignedAttributes,
    onAssignedAttributesChange,
    variants,
    onVariantsChange,
}: MultiAttributeVariantManagerProps) {
    const { i18n } = useTranslation();
    const isAr = i18n.language === "ar";

    const [allAttributes, setAllAttributes] = useState<VariantAttribute[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedValueIdsByAttr, setSelectedValueIdsByAttr] = useState<Record<number, number[]>>({});
    const [bulkPrice, setBulkPrice] = useState<string>("");
    const [bulkStock, setBulkStock] = useState<string>("");

    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const res = await fetch("/api/admin/variant-attributes");
                const data = await res.json();
                if (mounted && res.ok) {
                    setAllAttributes(data.attributes || []);
                }
            } catch {
                // ignore
            } finally {
                if (mounted) setLoading(false);
            }
        })();
        return () => {
            mounted = false;
        };
    }, []);

    // Pre-populate selected values from existing variants when editing
    useEffect(() => {
        if (variants.length === 0) return;
        setSelectedValueIdsByAttr((prev) => {
            if (Object.keys(prev).length > 0) return prev;
            const initial: Record<number, number[]> = {};
            for (const v of variants) {
                for (const av of v.attribute_values || []) {
                    if (!initial[av.attribute_id]) initial[av.attribute_id] = [];
                    if (!initial[av.attribute_id].includes(av.value_id)) {
                        initial[av.attribute_id].push(av.value_id);
                    }
                }
            }
            return initial;
        });
    }, [variants]);

    const assignedAttrIds = useMemo(
        () => new Set(assignedAttributes.map((a) => a.attribute_id)),
        [assignedAttributes]
    );

    const toggleAssignAttribute = (attr: VariantAttribute) => {
        if (assignedAttrIds.has(attr.id)) {
            onAssignedAttributesChange(
                assignedAttributes.filter((a) => a.attribute_id !== attr.id)
            );
            setSelectedValueIdsByAttr((prev) => {
                const next = { ...prev };
                delete next[attr.id];
                return next;
            });
        } else {
            onAssignedAttributesChange([
                ...assignedAttributes,
                {
                    attribute_id: attr.id,
                    sort_order: assignedAttributes.length,
                    is_required: true,
                    attribute: attr,
                },
            ]);
        }
    };

    const toggleValueForAttribute = (attrId: number, valueId: number) => {
        setSelectedValueIdsByAttr((prev) => {
            const current = prev[attrId] || [];
            const next = current.includes(valueId)
                ? current.filter((id) => id !== valueId)
                : [...current, valueId];
            return { ...prev, [attrId]: next };
        });
    };

    // Detect duplicate SKUs & combination keys for inline warnings
    const { dupSkus, dupCombos } = useMemo(() => {
        const skuCount: Record<string, number> = {};
        const comboCount: Record<string, number> = {};
        for (const v of variants) {
            if (v.sku && v.sku.trim()) {
                const k = v.sku.trim().toLowerCase();
                skuCount[k] = (skuCount[k] || 0) + 1;
            }
            const ck =
                v.combination_key ||
                buildCombinationKey((v.attribute_values || []).map((a) => a.value_id));
            if (ck) comboCount[ck] = (comboCount[ck] || 0) + 1;
        }
        return {
            dupSkus: new Set(Object.keys(skuCount).filter((k) => skuCount[k] > 1)),
            dupCombos: new Set(Object.keys(comboCount).filter((k) => comboCount[k] > 1)),
        };
    }, [variants]);

    const handleGenerateCombinations = () => {
        const groups = assignedAttributes
            .map((pa) => {
                const attr = allAttributes.find((a) => a.id === pa.attribute_id);
                if (!attr) return null;
                const chosenIds = selectedValueIdsByAttr[attr.id] || [];
                const values = (attr.values || []).filter((v) => chosenIds.includes(v.id));
                if (values.length === 0) return null;
                return {
                    attribute_id: attr.id,
                    attribute_slug: attr.slug,
                    attribute_name_en: attr.name_en,
                    attribute_name_ar: attr.name_ar ?? attr.name_en,
                    values,
                };
            })
            .filter(Boolean) as {
            attribute_id: number;
            attribute_slug: string;
            attribute_name_en: string;
            attribute_name_ar: string;
            values: any[];
        }[];

        if (groups.length === 0) {
            toast.error(
                isAr
                    ? "اختر خاصية واحدة على الأقل وحدد قيماً لها أولاً"
                    : "Select at least one attribute and check one or more values first."
            );
            return;
        }

        const combos: VariantAttributeAssignment[][] = generateCartesianCombinations(groups);
        const existingByKey = new Map<string, ProductVariantAdminView>();
        const usedSkus = new Set<string>();

        for (const v of variants) {
            const key =
                v.combination_key ||
                buildCombinationKey((v.attribute_values || []).map((a) => a.value_id));
            if (key) existingByKey.set(key, v);
            if (v.sku) usedSkus.add(v.sku.trim().toLowerCase());
        }

        let addedCount = 0;
        const nextVariants: ProductVariantAdminView[] = [...variants];

        const basePrice = bulkPrice !== "" ? Number(bulkPrice) : Number(defaultPrice || 0);
        const baseStock = bulkStock !== "" ? Number(bulkStock) : Number(defaultStock || 0);

        for (const assignmentList of combos) {
            const key = buildCombinationKey(assignmentList.map((a) => a.value_id));
            if (existingByKey.has(key)) continue;

            const labelEn = formatVariantLabel(assignmentList, "en", " / ");
            const labelAr = formatVariantLabel(assignmentList, "ar", " / ");
            const sku = generateVariantSku(productSlug || productNameEn || "prod", assignmentList, usedSkus);
            usedSkus.add(sku.toLowerCase());

            const comboSlug = `${slugifyVariantSegment(productSlug || productNameEn || "product")}-${slugifyVariantSegment(labelEn)}`;

            // Inherit image & gallery from any existing variant that shares an attribute value (e.g., same Scent),
            // otherwise fall back to the parent product's main image.
            const matchingExisting = variants.find(
                (ev) =>
                    ev.image &&
                    ev.image.trim().length > 0 &&
                    (ev.attribute_values || []).some((eav) =>
                        assignmentList.some((a) => a.value_id === eav.value_id)
                    )
            );
            const inheritedImage = matchingExisting?.image || defaultImage || "";
            const inheritedGallery = matchingExisting?.gallery || [];

            nextVariants.push({
                id: 0,
                product_id: 0,
                name_en: `${productNameEn || "Product"} - ${labelEn}`.trim(),
                name_ar: `${productNameAr || productNameEn || ""} - ${labelAr}`.trim(),
                price: basePrice,
                stock: baseStock,
                discount: 0,
                description_en: "",
                description_ar: "",
                type_en: labelEn,
                type_ar: labelAr,
                sku,
                is_available: true,
                is_visible: true,
                show_in_listing: true,
                combination_key: key,
                attribute_values: assignmentList,
                image: inheritedImage,
                gallery: inheritedGallery,
                slug: comboSlug,
                materials: [],
            });
            addedCount++;
        }

        onVariantsChange(nextVariants);
        if (addedCount > 0) {
            toast.success(
                isAr
                    ? `تم إنشاء ${addedCount} تركيبة جديدة`
                    : `Generated ${addedCount} new combination(s)`
            );
        } else {
            toast.info(
                isAr ? "جميع التركيبات المحددة موجودة بالفعل" : "All selected combinations already exist."
            );
        }
    };

    const handleAutoFillSkus = () => {
        const usedSkus = new Set<string>(
            variants.filter((v) => v.sku?.trim()).map((v) => v.sku!.trim().toLowerCase())
        );
        const updated = variants.map((v) => {
            if (v.sku && v.sku.trim()) return v;
            const sku = generateVariantSku(
                productSlug || productNameEn || "prod",
                v.attribute_values || [],
                usedSkus
            );
            usedSkus.add(sku.toLowerCase());
            return { ...v, sku };
        });
        onVariantsChange(updated);
        toast.success(isAr ? "تم إنشاء رموز SKU المفقودة" : "Generated missing SKUs");
    };

    const updateVariantField = (idx: number, patch: Partial<ProductVariantAdminView>) => {
        const updated = variants.map((v, i) => (i === idx ? { ...v, ...patch } : v));
        onVariantsChange(updated);
    };

    const removeCombination = (idx: number) => {
        onVariantsChange(variants.filter((_, i) => i !== idx));
    };

    if (loading) {
        return <div className="text-xs text-gray-500 py-3">{isAr ? "جاري تحميل الخصائص..." : "Loading attributes..."}</div>;
    }

    return (
        <div className="bg-indigo-50/40 border border-indigo-200 rounded-xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="text-base font-semibold text-indigo-950 flex items-center gap-2">
                        <Layers className="w-4 h-4 text-indigo-600" />
                        {isAr ? "منشئ التركيبات متعددة الخصائص" : "Multi-Attribute Combination Builder"}
                    </h3>
                    <p className="text-xs text-indigo-800/70 mt-0.5">
                        {isAr
                            ? "اختر الخصائص (مثل الرائحة + الحجم) وحدد القيم لتوليد جميع التركيبات تلقائياً."
                            : "Choose attributes (e.g., Scent + Size) and select values to auto-generate combinations."}
                    </p>
                </div>
                <Link
                    href="/admin/products/attributes"
                    target="_blank"
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:text-indigo-900 bg-white px-2.5 py-1.5 rounded-lg border border-indigo-200"
                >
                    <ExternalLink size={12} />
                    {isAr ? "إدارة الخصائص" : "Manage Attributes"}
                </Link>
            </div>

            {allAttributes.length === 0 ? (
                <div className="bg-white border border-dashed border-indigo-200 rounded-lg p-4 text-xs text-gray-600 flex items-center justify-between gap-3">
                    <span>
                        {isAr
                            ? "لا توجد خصائص مضافة بعد. يمكنك إنشاء خصائص مثل الرائحة والحجم من صفحة إدارة الخصائص."
                            : "No global attributes found yet. Run the SQL migration or create attributes first."}
                    </span>
                    <Link
                        href="/admin/products/attributes"
                        className="text-indigo-600 font-semibold whitespace-nowrap hover:underline"
                    >
                        {isAr ? "إضافة خصائص" : "Add Attributes →"}
                    </Link>
                </div>
            ) : (
                <>
                    {/* Step 1: Choose Attributes for this Product */}
                    <div className="space-y-2">
                        <label className="block text-xs font-semibold text-gray-700 uppercase">
                            {isAr ? "1. اختر خصائص هذا المنتج" : "1. Select Attributes for This Product"}
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {allAttributes.map((attr) => {
                                const selected = assignedAttrIds.has(attr.id);
                                return (
                                    <button
                                        key={attr.id}
                                        type="button"
                                        onClick={() => toggleAssignAttribute(attr)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                                            selected
                                                ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                                                : "bg-white text-gray-700 border-gray-300 hover:border-indigo-400"
                                        }`}
                                    >
                                        {selected && <Check size={12} />}
                                        {isAr ? attr.name_ar || attr.name_en : attr.name_en}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Step 2: Choose Values per Assigned Attribute */}
                    {assignedAttributes.length > 0 && (
                        <div className="space-y-3">
                            <label className="block text-xs font-semibold text-gray-700 uppercase">
                                {isAr ? "2. حدد القيم المتاحة لكل خاصية" : "2. Pick Values for Each Attribute"}
                            </label>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {assignedAttributes.map((pa) => {
                                    const attr = allAttributes.find((a) => a.id === pa.attribute_id);
                                    if (!attr) return null;
                                    const selectedIds = selectedValueIdsByAttr[attr.id] || [];
                                    return (
                                        <div
                                            key={attr.id}
                                            className="bg-white border border-gray-200 rounded-lg p-3 space-y-2"
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-gray-800">
                                                    {isAr ? attr.name_ar || attr.name_en : attr.name_en}
                                                </span>
                                                <span className="text-[10px] text-gray-500">
                                                    {selectedIds.length} / {(attr.values || []).length}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {(attr.values || []).map((val) => {
                                                    const checked = selectedIds.includes(val.id);
                                                    return (
                                                        <button
                                                            key={val.id}
                                                            type="button"
                                                            onClick={() => toggleValueForAttribute(attr.id, val.id)}
                                                            className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                                                                checked
                                                                    ? "bg-emerald-600 text-white border-emerald-600"
                                                                    : "bg-gray-50 text-gray-700 border-gray-200 hover:border-emerald-400"
                                                            }`}
                                                        >
                                                            {isAr ? val.value_ar || val.value_en : val.value_en}
                                                        </button>
                                                    );
                                                })}
                                                {(attr.values || []).length === 0 && (
                                                    <span className="text-[11px] text-gray-400 italic">
                                                        {isAr ? "لا توجد قيم بعد" : "No values yet"}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Step 3: Generator Bar */}
                            <div className="flex flex-wrap items-end gap-2 bg-white border border-gray-200 rounded-lg p-3">
                                <div>
                                    <label className="block text-[10px] font-medium text-gray-500 uppercase mb-1">
                                        {isAr ? "السعر الافتراضي" : "Default Price"}
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={bulkPrice}
                                        onChange={(e) => setBulkPrice(e.target.value)}
                                        placeholder={String(defaultPrice || 0)}
                                        className="border rounded-md px-2.5 py-1.5 text-xs w-28"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-medium text-gray-500 uppercase mb-1">
                                        {isAr ? "المخزون الافتراضي" : "Default Stock"}
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={bulkStock}
                                        onChange={(e) => setBulkStock(e.target.value)}
                                        placeholder={String(defaultStock || 0)}
                                        className="border rounded-md px-2.5 py-1.5 text-xs w-28"
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={handleGenerateCombinations}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-md hover:bg-indigo-700 shadow-sm"
                                >
                                    <Sparkles size={14} />
                                    {isAr ? "توليد التركيبات" : "Generate Combinations"}
                                </button>
                                {variants.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleAutoFillSkus}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-gray-100 text-gray-700 text-xs font-medium rounded-md hover:bg-gray-200 border"
                                    >
                                        <Hash size={12} />
                                        {isAr ? "توليد SKU المفقود" : "Auto-fill SKUs"}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Warnings */}
            {(dupSkus.size > 0 || dupCombos.size > 0) && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700 flex items-start gap-2">
                    <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
                    <div>
                        {dupSkus.size > 0 && (
                            <p>
                                {isAr
                                    ? `يوجد رموز SKU مكررة: ${Array.from(dupSkus).join(", ")}`
                                    : `Duplicate SKUs detected: ${Array.from(dupSkus).join(", ")}`}
                            </p>
                        )}
                        {dupCombos.size > 0 && (
                            <p>
                                {isAr
                                    ? "يوجد تركيبات مكررة بنفس الخصائص."
                                    : "Duplicate attribute combinations detected."}
                            </p>
                        )}
                    </div>
                </div>
            )}

            {/* Quick Matrix Summary Table */}
            {variants.length > 0 && (
                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-gray-50 border-b flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                        <span className="font-semibold">
                            {isAr
                                ? `التركيبات (${variants.length})`
                                : `Combinations Matrix (${variants.length})`}
                        </span>
                        <div className="flex items-center gap-3 flex-wrap">
                            <button
                                type="button"
                                onClick={() => onVariantsChange(variants.map((v) => ({ ...v, show_in_listing: false })))}
                                className="text-[11px] px-2 py-0.5 rounded bg-white border border-gray-300 hover:bg-gray-100 text-gray-700"
                                title={isAr ? "إخفاء كل التركيبات من الصفحة الرئيسية والمتجر (تظهر داخل المنتج فقط)" : "Hide all combinations from Home/Shop (show inside product page only)"}
                            >
                                {isAr ? "إخفاء الكل من الرئيسية" : "Hide all from Home"}
                            </button>
                            <button
                                type="button"
                                onClick={() => onVariantsChange(variants.map((v) => ({ ...v, show_in_listing: true })))}
                                className="text-[11px] px-2 py-0.5 rounded bg-white border border-gray-300 hover:bg-gray-100 text-gray-700"
                            >
                                {isAr ? "إظهار الكل في الرئيسية" : "Show all on Home"}
                            </button>
                            <span className="text-[11px]">
                                {isAr
                                    ? `متاح: ${variants.filter((v) => v.is_available !== false).length}`
                                    : `Available: ${variants.filter((v) => v.is_available !== false).length} · Unavailable: ${variants.filter((v) => v.is_available === false).length}`}
                            </span>
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="bg-gray-50 text-gray-500 border-b">
                                <tr>
                                    <th className="px-3 py-2 text-start">{isAr ? "التركيبة" : "Combination"}</th>
                                    <th className="px-2 py-2 text-start">SKU</th>
                                    <th className="px-2 py-2 text-start">{isAr ? "السعر" : "Price"}</th>
                                    <th className="px-2 py-2 text-start">{isAr ? "خصم" : "Disc."}</th>
                                    <th className="px-2 py-2 text-start">{isAr ? "المخزون" : "Stock"}</th>
                                    <th className="px-2 py-2 text-center" title={isAr ? "متاح للشراء" : "Available for purchase"}>{isAr ? "متاح" : "Available"}</th>
                                    <th className="px-2 py-2 text-center" title={isAr ? "تظهر ككارت منفصل في الرئيسية والمتجر" : "Show as separate card on Home & Shop"}>{isAr ? "عرض بالرئيسية" : "Show on Home"}</th>
                                    <th className="px-2 py-2 text-center">{isAr ? "إزالة" : "Exclude"}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {variants.map((v, idx) => {
                                    const comboKey =
                                        v.combination_key ||
                                        buildCombinationKey((v.attribute_values || []).map((a) => a.value_id));
                                    const isDupSku = !!(v.sku && dupSkus.has(v.sku.trim().toLowerCase()));
                                    const isDupCombo = !!(comboKey && dupCombos.has(comboKey));
                                    const isAvailable = v.is_available !== false;

                                    return (
                                        <tr
                                            key={v.id || v.slug || idx}
                                            className={`${!isAvailable ? "bg-gray-50 opacity-70" : ""} ${
                                                isDupSku || isDupCombo ? "bg-red-50/40" : ""
                                            }`}
                                        >
                                            <td className="px-3 py-2 font-medium text-gray-800 whitespace-nowrap">
                                                {(v.attribute_values || []).length > 0 ? (
                                                    <div className="flex flex-wrap gap-1">
                                                        {(v.attribute_values || []).map((av) => (
                                                            <span
                                                                key={`${av.attribute_id}-${av.value_id}`}
                                                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[10px]"
                                                            >
                                                                {isAr ? av.value_ar || av.value_en : av.value_en}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span>{v.type_en || v.name_en || `#${idx + 1}`}</span>
                                                )}
                                            </td>
                                            <td className="px-2 py-2">
                                                <input
                                                    type="text"
                                                    value={v.sku || ""}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, { sku: e.target.value })
                                                    }
                                                    placeholder="SKU"
                                                    className={`border rounded px-2 py-1 w-28 font-mono text-[11px] ${
                                                        isDupSku ? "border-red-500 bg-red-50" : "border-gray-300"
                                                    }`}
                                                />
                                            </td>
                                            <td className="px-2 py-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={v.price ?? 0}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, {
                                                            price: Number(e.target.value || 0),
                                                        })
                                                    }
                                                    className="border border-gray-300 rounded px-2 py-1 w-20"
                                                />
                                            </td>
                                            <td className="px-2 py-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={v.discount ?? 0}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, {
                                                            discount: Number(e.target.value || 0),
                                                        })
                                                    }
                                                    className="border border-gray-300 rounded px-2 py-1 w-16"
                                                />
                                            </td>
                                            <td className="px-2 py-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={v.stock ?? 0}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, {
                                                            stock: Math.max(0, Number(e.target.value || 0)),
                                                        })
                                                    }
                                                    className="border border-gray-300 rounded px-2 py-1 w-16"
                                                />
                                            </td>
                                            <td className="px-2 py-2 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={isAvailable}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, {
                                                            is_available: e.target.checked,
                                                        })
                                                    }
                                                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                                                />
                                            </td>
                                            <td className="px-2 py-2 text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={v.show_in_listing !== false}
                                                    onChange={(e) =>
                                                        updateVariantField(idx, {
                                                            show_in_listing: e.target.checked,
                                                        })
                                                    }
                                                    title={
                                                        v.show_in_listing !== false
                                                            ? (isAr ? "تظهر ككارت منفصل في الرئيسية والمتجر" : "Shown as a separate card on Home & Shop")
                                                            : (isAr ? "تظهر داخل صفحة المنتج فقط" : "Hidden from Home & Shop; selectable inside product page only")
                                                    }
                                                    className="w-4 h-4 accent-blue-600 cursor-pointer"
                                                />
                                            </td>
                                            <td className="px-2 py-2 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => removeCombination(idx)}
                                                    className="text-gray-400 hover:text-red-600 p-1"
                                                    title={isAr ? "استبعاد هذه التركيبة" : "Exclude combination"}
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
