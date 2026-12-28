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

        const { data: values, error } = await supabaseAdmin
            .schema("store")
            .from("variant_attribute_values")
            .select("*")
            .eq("attribute_id", attributeId)
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true });

        if (error) throw error;
        return NextResponse.json({ values: values || [] });
    } catch (error: any) {
        console.error("[API] GET /api/admin/variant-attributes/[id]/values error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to fetch attribute values" },
            { status: 500 }
        );
    }
}

export async function POST(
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
        const valueEn = String(body.value_en || "").trim();
        const valueAr = String(body.value_ar || "").trim() || valueEn;
        const slug = normalizeAttributeSlug(body.slug, valueEn);
        const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
        const isActive = body.is_active !== false;

        if (!valueEn) {
            return NextResponse.json({ error: "Value English name (value_en) is required." }, { status: 400 });
        }

        const { data: created, error } = await supabaseAdmin
            .schema("store")
            .from("variant_attribute_values")
            .insert({
                attribute_id: attributeId,
                slug,
                value_en: valueEn,
                value_ar: valueAr,
                sort_order: sortOrder,
                is_active: isActive,
            })
            .select("*")
            .single();

        if (error) {
            if (error.code === "23505") {
                return NextResponse.json(
                    { error: `The value "${valueEn}" already exists for this attribute.` },
                    { status: 409 }
                );
            }
            throw error;
        }

        return NextResponse.json({ value: created }, { status: 201 });
    } catch (error: any) {
        console.error("[API] POST /api/admin/variant-attributes/[id]/values error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to create attribute value" },
            { status: 500 }
        );
    }
}
