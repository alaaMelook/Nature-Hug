import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import { normalizeAttributeSlug } from "@/lib/services/variantAttributeService";

async function handleUpdate(
    request: NextRequest,
    { params }: { params: Promise<{ id: string; valueId: string }> }
) {
    try {
        const { id, valueId } = await params;
        const attributeId = Number(id);
        const valId = Number(valueId);
        if (!Number.isFinite(attributeId) || attributeId <= 0 || !Number.isFinite(valId) || valId <= 0) {
            return NextResponse.json({ error: "Invalid attribute or value ID" }, { status: 400 });
        }

        const body = await request.json();
        const updates: Record<string, any> = {};

        if (body.value_en !== undefined) {
            const valueEn = String(body.value_en || "").trim();
            if (!valueEn) {
                return NextResponse.json({ error: "value_en cannot be empty." }, { status: 400 });
            }
            updates.value_en = valueEn;
        }
        if (body.value_ar !== undefined) {
            updates.value_ar = String(body.value_ar || "").trim() || null;
        }
        if (body.slug !== undefined) {
            updates.slug = normalizeAttributeSlug(body.slug, updates.value_en || `val-${valId}`);
        }
        if (body.sort_order !== undefined) {
            updates.sort_order = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
        }
        if (body.is_active !== undefined) {
            updates.is_active = Boolean(body.is_active);
        }

        if (Object.keys(updates).length === 0) {
            return NextResponse.json({ error: "No fields provided to update." }, { status: 400 });
        }

        const { data: updated, error } = await supabaseAdmin
            .schema("store")
            .from("variant_attribute_values")
            .update(updates)
            .eq("id", valId)
            .eq("attribute_id", attributeId)
            .select("*")
            .maybeSingle();

        if (error) {
            if (error.code === "23505") {
                return NextResponse.json(
                    { error: "A value with that name or slug already exists for this attribute." },
                    { status: 409 }
                );
            }
            throw error;
        }
        if (!updated) {
            return NextResponse.json({ error: "Attribute value not found" }, { status: 404 });
        }

        return NextResponse.json({ value: updated });
    } catch (error: any) {
        console.error("[API] PATCH /api/admin/variant-attributes/[id]/values/[valueId] error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to update attribute value" },
            { status: 500 }
        );
    }
}

export const PATCH = handleUpdate;
export const PUT = handleUpdate;

export async function DELETE(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string; valueId: string }> }
) {
    try {
        const { id, valueId } = await params;
        const attributeId = Number(id);
        const valId = Number(valueId);
        if (!Number.isFinite(attributeId) || attributeId <= 0 || !Number.isFinite(valId) || valId <= 0) {
            return NextResponse.json({ error: "Invalid attribute or value ID" }, { status: 400 });
        }

        const { count: usageCount } = await supabaseAdmin
            .schema("store")
            .from("product_variant_attribute_values")
            .select("id", { count: "exact", head: true })
            .eq("attribute_value_id", valId);

        if ((usageCount || 0) > 0) {
            return NextResponse.json(
                {
                    error: "Cannot delete this value because it is used by one or more product variants. Remove or deactivate those combinations first, or mark this value inactive.",
                },
                { status: 409 }
            );
        }

        const { error } = await supabaseAdmin
            .schema("store")
            .from("variant_attribute_values")
            .delete()
            .eq("id", valId)
            .eq("attribute_id", attributeId);

        if (error) throw error;
        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error("[API] DELETE /api/admin/variant-attributes/[id]/values/[valueId] error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to delete attribute value" },
            { status: 500 }
        );
    }
}
