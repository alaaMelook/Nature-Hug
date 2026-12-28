"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
    Plus,
    Trash2,
    Pencil,
    Check,
    X,
    Tag,
    ChevronDown,
    ChevronUp,
    Loader2,
    ToggleLeft,
    ToggleRight,
    AlertCircle,
} from "lucide-react";
import type {
    VariantAttribute,
    VariantAttributeValue,
} from "@/domain/entities/database/variantAttribute";
import { slugifyVariantSegment } from "@/lib/utils/variantCombinations";

export function VariantAttributesScreen() {
    const { i18n } = useTranslation();
    const isAr = i18n.language === "ar";

    const [attributes, setAttributes] = useState<VariantAttribute[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

    // Create new attribute state
    const [showCreateForm, setShowCreateForm] = useState(false);
    const [newAttrNameEn, setNewAttrNameEn] = useState("");
    const [newAttrNameAr, setNewAttrNameAr] = useState("");
    const [newAttrSlug, setNewAttrSlug] = useState("");
    const [creating, setCreating] = useState(false);

    // Edit attribute state
    const [editingAttrId, setEditingAttrId] = useState<number | null>(null);
    const [editAttrData, setEditAttrData] = useState<{ name_en: string; name_ar: string; slug: string }>({
        name_en: "",
        name_ar: "",
        slug: "",
    });

    // Add value state per attribute
    const [newValues, setNewValues] = useState<Record<number, { value_en: string; value_ar: string }>>({});
    const [addingValueFor, setAddingValueFor] = useState<number | null>(null);

    // Edit value state
    const [editingValueId, setEditingValueId] = useState<number | null>(null);
    const [editValueData, setEditValueData] = useState<{ value_en: string; value_ar: string }>({
        value_en: "",
        value_ar: "",
    });

    const loadAttributes = useCallback(async () => {
        try {
            setLoading(true);
            const res = await fetch("/api/admin/variant-attributes?includeInactive=true");
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to load attributes");
            const list: VariantAttribute[] = data.attributes || [];
            setAttributes(list);
            setExpandedIds((prev) => {
                if (prev.size > 0) return prev;
                return new Set(list.map((a) => a.id));
            });
        } catch (err: any) {
            toast.error(err.message || (isAr ? "فشل تحميل الخصائص" : "Failed to load attributes"));
        } finally {
            setLoading(false);
        }
    }, [isAr]);

    useEffect(() => {
        loadAttributes();
    }, [loadAttributes]);

    const toggleExpand = (id: number) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleCreateAttribute = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newAttrNameEn.trim()) {
            toast.error(isAr ? "اسم الخاصية بالإنجليزية مطلوب" : "English name is required");
            return;
        }
        try {
            setCreating(true);
            const res = await fetch("/api/admin/variant-attributes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name_en: newAttrNameEn.trim(),
                    name_ar: newAttrNameAr.trim() || newAttrNameEn.trim(),
                    slug: newAttrSlug.trim() || slugifyVariantSegment(newAttrNameEn),
                    sort_order: attributes.length,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to create attribute");
            toast.success(isAr ? "تمت إضافة الخاصية بنجاح" : "Attribute created successfully");
            setNewAttrNameEn("");
            setNewAttrNameAr("");
            setNewAttrSlug("");
            setShowCreateForm(false);
            await loadAttributes();
            if (data.attribute?.id) {
                setExpandedIds((prev) => new Set([...prev, data.attribute.id]));
            }
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setCreating(false);
        }
    };

    const handleSaveAttribute = async (attrId: number) => {
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attrId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name_en: editAttrData.name_en.trim(),
                    name_ar: editAttrData.name_ar.trim(),
                    slug: editAttrData.slug.trim(),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to update attribute");
            toast.success(isAr ? "تم تحديث الخاصية" : "Attribute updated");
            setEditingAttrId(null);
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleToggleAttributeActive = async (attr: VariantAttribute) => {
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attr.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ is_active: !attr.is_active }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to update status");
            toast.success(isAr ? "تم تحديث الحالة" : "Status updated");
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleDeleteAttribute = async (attr: VariantAttribute) => {
        if (!confirm(isAr ? `هل أنت متأكد من حذف "${attr.name_ar || attr.name_en}"؟` : `Delete attribute "${attr.name_en}"?`)) {
            return;
        }
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attr.id}`, {
                method: "DELETE",
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to delete attribute");
            toast.success(isAr ? "تم حذف الخاصية" : "Attribute deleted");
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleAddValue = async (attrId: number) => {
        const draft = newValues[attrId] || { value_en: "", value_ar: "" };
        if (!draft.value_en.trim()) {
            toast.error(isAr ? "القيمة بالإنجليزية مطلوبة" : "Value (EN) is required");
            return;
        }
        try {
            setAddingValueFor(attrId);
            const res = await fetch(`/api/admin/variant-attributes/${attrId}/values`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    value_en: draft.value_en.trim(),
                    value_ar: draft.value_ar.trim() || draft.value_en.trim(),
                    slug: slugifyVariantSegment(draft.value_en),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to add value");
            toast.success(isAr ? "تمت إضافة القيمة" : "Value added");
            setNewValues((prev) => ({ ...prev, [attrId]: { value_en: "", value_ar: "" } }));
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        } finally {
            setAddingValueFor(null);
        }
    };

    const handleSaveValue = async (attrId: number, valueId: number) => {
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attrId}/values/${valueId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    value_en: editValueData.value_en.trim(),
                    value_ar: editValueData.value_ar.trim(),
                    slug: slugifyVariantSegment(editValueData.value_en),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to update value");
            toast.success(isAr ? "تم تحديث القيمة" : "Value updated");
            setEditingValueId(null);
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleToggleValueActive = async (attrId: number, val: VariantAttributeValue) => {
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attrId}/values/${val.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ is_active: !val.is_active }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to update value status");
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    const handleDeleteValue = async (attrId: number, val: VariantAttributeValue) => {
        if (!confirm(isAr ? `حذف القيمة "${val.value_ar || val.value_en}"؟` : `Delete value "${val.value_en}"?`)) {
            return;
        }
        try {
            const res = await fetch(`/api/admin/variant-attributes/${attrId}/values/${val.id}`, {
                method: "DELETE",
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to delete value");
            toast.success(isAr ? "تم حذف القيمة" : "Value deleted");
            await loadAttributes();
        } catch (err: any) {
            toast.error(err.message);
        }
    };

    return (
        <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <Tag className="w-6 h-6 text-primary-600" />
                        {isAr ? "خصائص المتغيرات" : "Variant Attributes"}
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">
                        {isAr
                            ? "قم بإدارة الخصائص (مثل الرائحة، الحجم، اللون) وقيمها لاستخدامها في إنشاء تركيبات المنتجات."
                            : "Manage reusable attributes (e.g., Scent, Size, Color) and their values for multi-attribute product combinations."}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowCreateForm((prev) => !prev)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
                >
                    <Plus size={16} />
                    {isAr ? "إضافة خاصية جديدة" : "New Attribute"}
                </button>
            </div>

            {/* Create Form */}
            {showCreateForm && (
                <form
                    onSubmit={handleCreateAttribute}
                    className="bg-white border border-primary-200 rounded-xl p-5 shadow-sm space-y-4"
                >
                    <h2 className="text-base font-semibold text-gray-800">
                        {isAr ? "إنشاء خاصية جديدة" : "Create New Attribute"}
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">
                                {isAr ? "الاسم (إنجليزي)" : "Name (English)"} *
                            </label>
                            <input
                                type="text"
                                value={newAttrNameEn}
                                onChange={(e) => {
                                    setNewAttrNameEn(e.target.value);
                                    setNewAttrSlug(slugifyVariantSegment(e.target.value));
                                }}
                                placeholder="e.g., Scent, Size, Color"
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">
                                {isAr ? "الاسم (عربي)" : "Name (Arabic)"}
                            </label>
                            <input
                                type="text"
                                dir="rtl"
                                value={newAttrNameAr}
                                onChange={(e) => setNewAttrNameAr(e.target.value)}
                                placeholder="مثال: الرائحة، الحجم، اللون"
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">
                                Slug
                            </label>
                            <input
                                type="text"
                                value={newAttrSlug}
                                onChange={(e) => setNewAttrSlug(slugifyVariantSegment(e.target.value))}
                                placeholder="auto-generated"
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono bg-gray-50"
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setShowCreateForm(false)}
                            className="px-4 py-2 text-sm border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
                        >
                            {isAr ? "إلغاء" : "Cancel"}
                        </button>
                        <button
                            type="submit"
                            disabled={creating}
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50"
                        >
                            {creating && <Loader2 size={14} className="animate-spin" />}
                            {isAr ? "حفظ الخاصية" : "Create Attribute"}
                        </button>
                    </div>
                </form>
            )}

            {/* List */}
            {loading ? (
                <div className="flex items-center justify-center py-16 text-gray-500">
                    <Loader2 className="w-6 h-6 animate-spin mr-2" />
                    <span>{isAr ? "جاري التحميل..." : "Loading attributes..."}</span>
                </div>
            ) : attributes.length === 0 ? (
                <div className="bg-white border border-dashed border-gray-300 rounded-xl p-10 text-center space-y-2">
                    <AlertCircle className="w-8 h-8 text-gray-400 mx-auto" />
                    <p className="text-sm font-medium text-gray-700">
                        {isAr ? "لا توجد خصائص بعد" : "No variant attributes yet"}
                    </p>
                    <p className="text-xs text-gray-500">
                        {isAr
                            ? "قم بتشغيل ملف الترحيل SQL أو أضف خاصية جديدة مثل الرائحة أو الحجم."
                            : "Run the database migration script or create your first attribute (e.g., Scent, Size)."}
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {attributes.map((attr) => {
                        const isExpanded = expandedIds.has(attr.id);
                        const isEditing = editingAttrId === attr.id;
                        const draft = newValues[attr.id] || { value_en: "", value_ar: "" };

                        return (
                            <div
                                key={attr.id}
                                className={`bg-white border rounded-xl shadow-sm overflow-hidden ${
                                    attr.is_active ? "border-gray-200" : "border-gray-200 opacity-75"
                                }`}
                            >
                                {/* Attribute Header */}
                                <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-gray-50/70">
                                    {isEditing ? (
                                        <div className="flex flex-wrap items-center gap-2 flex-1">
                                            <input
                                                type="text"
                                                value={editAttrData.name_en}
                                                onChange={(e) =>
                                                    setEditAttrData((p) => ({ ...p, name_en: e.target.value }))
                                                }
                                                className="border rounded px-2.5 py-1.5 text-sm"
                                                placeholder="Name (EN)"
                                            />
                                            <input
                                                type="text"
                                                dir="rtl"
                                                value={editAttrData.name_ar}
                                                onChange={(e) =>
                                                    setEditAttrData((p) => ({ ...p, name_ar: e.target.value }))
                                                }
                                                className="border rounded px-2.5 py-1.5 text-sm"
                                                placeholder="الاسم (عربي)"
                                            />
                                            <input
                                                type="text"
                                                value={editAttrData.slug}
                                                onChange={(e) =>
                                                    setEditAttrData((p) => ({
                                                        ...p,
                                                        slug: slugifyVariantSegment(e.target.value),
                                                    }))
                                                }
                                                className="border rounded px-2.5 py-1.5 text-sm font-mono w-32"
                                                placeholder="slug"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleSaveAttribute(attr.id)}
                                                className="p-1.5 bg-emerald-600 text-white rounded hover:bg-emerald-700"
                                            >
                                                <Check size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setEditingAttrId(null)}
                                                className="p-1.5 bg-gray-200 text-gray-700 rounded hover:bg-gray-300"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => toggleExpand(attr.id)}
                                            className="flex items-center gap-3 text-left flex-1 min-w-0"
                                        >
                                            {isExpanded ? (
                                                <ChevronUp size={18} className="text-gray-400" />
                                            ) : (
                                                <ChevronDown size={18} className="text-gray-400" />
                                            )}
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-semibold text-gray-900">
                                                        {isAr ? attr.name_ar || attr.name_en : attr.name_en}
                                                    </span>
                                                    {attr.name_ar && attr.name_ar !== attr.name_en && (
                                                        <span className="text-xs text-gray-500">
                                                            ({isAr ? attr.name_en : attr.name_ar})
                                                        </span>
                                                    )}
                                                    <span className="text-[11px] font-mono bg-gray-200 text-gray-600 px-1.5 py-0.5 rounded">
                                                        {attr.slug}
                                                    </span>
                                                    <span className="text-[11px] bg-primary-50 text-primary-700 px-2 py-0.5 rounded-full font-medium">
                                                        {(attr.values || []).length} {isAr ? "قيم" : "values"}
                                                    </span>
                                                    {!attr.is_active && (
                                                        <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                                                            {isAr ? "غير مفعل" : "Inactive"}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </button>
                                    )}

                                    {!isEditing && (
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => handleToggleAttributeActive(attr)}
                                                title={attr.is_active ? "Deactivate" : "Activate"}
                                                className="p-1.5 text-gray-500 hover:text-primary-600 rounded hover:bg-gray-200/70"
                                            >
                                                {attr.is_active ? (
                                                    <ToggleRight size={20} className="text-emerald-600" />
                                                ) : (
                                                    <ToggleLeft size={20} className="text-gray-400" />
                                                )}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingAttrId(attr.id);
                                                    setEditAttrData({
                                                        name_en: attr.name_en,
                                                        name_ar: attr.name_ar || "",
                                                        slug: attr.slug,
                                                    });
                                                }}
                                                className="p-1.5 text-gray-500 hover:text-blue-600 rounded hover:bg-blue-50"
                                            >
                                                <Pencil size={15} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteAttribute(attr)}
                                                className="p-1.5 text-gray-500 hover:text-red-600 rounded hover:bg-red-50"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Values Body */}
                                {isExpanded && (
                                    <div className="p-4 border-t border-gray-100 space-y-4">
                                        <div className="flex flex-wrap gap-2">
                                            {(attr.values || []).map((val) => {
                                                const isEditingVal = editingValueId === val.id;
                                                if (isEditingVal) {
                                                    return (
                                                        <div
                                                            key={val.id}
                                                            className="flex items-center gap-1.5 bg-blue-50 border border-blue-200 rounded-lg p-1.5"
                                                        >
                                                            <input
                                                                type="text"
                                                                value={editValueData.value_en}
                                                                onChange={(e) =>
                                                                    setEditValueData((p) => ({
                                                                        ...p,
                                                                        value_en: e.target.value,
                                                                    }))
                                                                }
                                                                className="border rounded px-2 py-1 text-xs w-28"
                                                                placeholder="EN"
                                                            />
                                                            <input
                                                                type="text"
                                                                dir="rtl"
                                                                value={editValueData.value_ar}
                                                                onChange={(e) =>
                                                                    setEditValueData((p) => ({
                                                                        ...p,
                                                                        value_ar: e.target.value,
                                                                    }))
                                                                }
                                                                className="border rounded px-2 py-1 text-xs w-28"
                                                                placeholder="عربي"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSaveValue(attr.id, val.id)}
                                                                className="p-1 bg-emerald-600 text-white rounded"
                                                            >
                                                                <Check size={12} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingValueId(null)}
                                                                className="p-1 bg-gray-200 text-gray-700 rounded"
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    );
                                                }

                                                return (
                                                    <div
                                                        key={val.id}
                                                        className={`group flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium ${
                                                            val.is_active
                                                                ? "bg-white border-gray-200 text-gray-800"
                                                                : "bg-gray-100 border-gray-200 text-gray-400 line-through"
                                                        }`}
                                                    >
                                                        <span>
                                                            {isAr ? val.value_ar || val.value_en : val.value_en}
                                                        </span>
                                                        {val.value_ar && val.value_ar !== val.value_en && (
                                                            <span className="text-[10px] text-gray-400">
                                                                ({isAr ? val.value_en : val.value_ar})
                                                            </span>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleValueActive(attr.id, val)}
                                                            className="ml-1 text-gray-400 hover:text-emerald-600"
                                                            title={val.is_active ? "Disable value" : "Enable value"}
                                                        >
                                                            {val.is_active ? (
                                                                <ToggleRight size={14} className="text-emerald-600" />
                                                            ) : (
                                                                <ToggleLeft size={14} />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingValueId(val.id);
                                                                setEditValueData({
                                                                    value_en: val.value_en,
                                                                    value_ar: val.value_ar || "",
                                                                });
                                                            }}
                                                            className="text-gray-400 hover:text-blue-600"
                                                        >
                                                            <Pencil size={12} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteValue(attr.id, val)}
                                                            className="text-gray-400 hover:text-red-600"
                                                        >
                                                            <Trash2 size={12} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Add New Value Row */}
                                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                                            <input
                                                type="text"
                                                value={draft.value_en}
                                                onChange={(e) =>
                                                    setNewValues((prev) => ({
                                                        ...prev,
                                                        [attr.id]: { ...draft, value_en: e.target.value },
                                                    }))
                                                }
                                                placeholder={isAr ? "قيمة جديدة (EN)..." : "New value (EN), e.g. Lavender"}
                                                className="border border-gray-300 rounded-lg px-3 py-1.5 text-xs flex-1 min-w-[160px]"
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") {
                                                        e.preventDefault();
                                                        handleAddValue(attr.id);
                                                    }
                                                }}
                                            />
                                            <input
                                                type="text"
                                                dir="rtl"
                                                value={draft.value_ar}
                                                onChange={(e) =>
                                                    setNewValues((prev) => ({
                                                        ...prev,
                                                        [attr.id]: { ...draft, value_ar: e.target.value },
                                                    }))
                                                }
                                                placeholder={isAr ? "القيمة (عربي)..." : "Value (AR), e.g. لافندر"}
                                                className="border border-gray-300 rounded-lg px-3 py-1.5 text-xs flex-1 min-w-[160px]"
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") {
                                                        e.preventDefault();
                                                        handleAddValue(attr.id);
                                                    }
                                                }}
                                            />
                                            <button
                                                type="button"
                                                disabled={addingValueFor === attr.id}
                                                onClick={() => handleAddValue(attr.id)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-gray-900 text-white text-xs font-medium rounded-lg hover:bg-gray-800 disabled:opacity-50"
                                            >
                                                {addingValueFor === attr.id ? (
                                                    <Loader2 size={12} className="animate-spin" />
                                                ) : (
                                                    <Plus size={12} />
                                                )}
                                                {isAr ? "إضافة قيمة" : "Add Value"}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
