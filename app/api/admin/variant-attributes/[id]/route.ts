import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import { normalizeAttributeSlug } from "@/lib/services/variantAttributeService";

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const attributeId = Number(id);
        if (!Number.isFinite(attributeId) || attributeId <= 0) {
            return NextResponse.json({ error: "Invalid attribute ID" }, { status: 400 });
        }

        const { data: attribute, error } = await supabaseAdmin
            .schema("store")
            .from("variant_attributes")
            .select("*")
            .eq("id", attributeId)
            .maybeSingle();

        if (error) throw error;
        if (!attribute) {
            return NextResponse.json({ error: "Attribute not found" }, { status: 404 });
        }

        const { data: values } = await supabaseAdmin
            .schema("store")
            .from("variant_attribute_values")
            .select("*")
            .eq("attribute_id", attributeId)
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true });

        return NextResponse.json({ attribute: { ...attribute, values: values || [] } });
    } catch (error: any) {
        console.error("[API] GET /api/admin/variant-attributes/[id] error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to fetch attribute" },
            { status: 500 }
        );
    }
}

async function handleUpdate(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const attributeId = Number(id);
        if (!Number.isFinite(attributeId) || attributeId <= 0) {
            return NextResponse.json({ error: "Invalid attribute ID" }, { status: 400 });
        }

        const body = await request.json();
        const updates: Record<string, any> = {};

        if (body.name_en !== undefined) {
            const nameEn = String(body.name_en || "").trim();
            if (!nameEn) {
                return NextResponse.json({ error: "name_en cannot be empty." }, { status: 400 });
            }
            updates.name_en = nameEn;
        }
        if (body.name_ar !== undefined) {
            updates.name_ar = String(body.name_ar || "").trim() || null;
        }
        if (body.slug !== undefined) {
            updates.slug = normalizeAttributeSlug(body.slug, updates.name_en || `attr-${attributeId}`);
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
            .from("variant_attributes")
            .update(updates)
            .eq("id", attributeId)
            .select("*")
            .maybeSingle();

        if (error) {
            if (error.code === "23505") {
                return NextResponse.json(
                    { error: `An attribute with slug "${updates.slug}" already exists.` },
                    { status: 409 }
                );
            }
            throw error;
        }
        if (!updated) {
            return NextResponse.json({ error: "Attribute not found" }, { status: 404 });
        }

        return NextResponse.json({ attribute: updated });
    } catch (error: any) {
        console.error("[API] PATCH /api/admin/variant-attributes/[id] error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to update attribute" },
            { status: 500 }
        );
    }
}

export const PATCH = handleUpdate;
export const PUT = handleUpdate;

export async function DELETE(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const attributeId = Number(id);
        if (!Number.isFinite(attributeId) || attributeId <= 0) {
            return NextResponse.json({ error: "Invalid attribute ID" }, { status: 400 });
        }

        // Block deletion if assigned to any product or variant
        const [{ count: pvaCount }, { count: pvavCount }] = await Promise.all([
            supabaseAdmin
                .schema("store")
                .from("product_variant_attributes")
                .select("id", { count: "exact", head: true })
                .eq("attribute_id", attributeId),
            supabaseAdmin
                .schema("store")
                .from("product_variant_attribute_values")
                .select("id", { count: "exact", head: true })
                .eq("attribute_id", attributeId),
        ]);

        if ((pvaCount || 0) > 0 || (pvavCount || 0) > 0) {
            return NextResponse.json(
                {
                    error: "Cannot delete this attribute because it is currently assigned to one or more products or variants. Remove it from those products first, or deactivate it instead.",
                },
                { status: 409 }
            );
        }

        const { error } = await supabaseAdmin
            .schema("store")
            .from("variant_attributes")
            .delete()
            .eq("id", attributeId);

        if (error) throw error;
        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error("[API] DELETE /api/admin/variant-attributes/[id] error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to delete attribute" },
            { status: 500 }
        );
    }
}
