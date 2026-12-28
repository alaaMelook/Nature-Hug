import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/data/datasources/supabase/admin";
import {
    fetchAllVariantAttributes,
    normalizeAttributeSlug,
} from "@/lib/services/variantAttributeService";

export async function GET(request: NextRequest) {
    try {
        const includeInactive = request.nextUrl.searchParams.get("includeInactive") === "true";
        const attributes = await fetchAllVariantAttributes({ includeInactive });
        return NextResponse.json({ attributes });
    } catch (error: any) {
        console.error("[API] GET /api/admin/variant-attributes error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to fetch variant attributes" },
            { status: 500 }
        );
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const nameEn = String(body.name_en || "").trim();
        const nameAr = String(body.name_ar || "").trim() || nameEn;
        const slug = normalizeAttributeSlug(body.slug, nameEn);
        const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
        const isActive = body.is_active !== false;

        if (!nameEn) {
            return NextResponse.json({ error: "Attribute English name (name_en) is required." }, { status: 400 });
        }

        const { data: created, error } = await supabaseAdmin
            .schema("store")
            .from("variant_attributes")
            .insert({
                slug,
                name_en: nameEn,
                name_ar: nameAr,
                sort_order: sortOrder,
                is_active: isActive,
            })
            .select("*")
            .single();

        if (error) {
            if (error.code === "23505") {
                return NextResponse.json(
                    { error: `An attribute with slug "${slug}" already exists.` },
                    { status: 409 }
                );
            }
            throw error;
        }

        // Optional inline initial values
        let values: any[] = [];
        if (Array.isArray(body.values) && body.values.length > 0) {
            const valRows = body.values
                .map((v: any, idx: number) => {
                    const valueEn = String(v.value_en || "").trim();
                    if (!valueEn) return null;
                    return {
                        attribute_id: created.id,
                        slug: normalizeAttributeSlug(v.slug, valueEn),
                        value_en: valueEn,
                        value_ar: String(v.value_ar || "").trim() || valueEn,
                        sort_order: Number.isFinite(Number(v.sort_order)) ? Number(v.sort_order) : idx,
                        is_active: v.is_active !== false,
                    };
                })
                .filter(Boolean);

            if (valRows.length > 0) {
                const { data: insertedVals, error: valErr } = await supabaseAdmin
                    .schema("store")
                    .from("variant_attribute_values")
                    .insert(valRows)
                    .select("*");
                if (valErr) throw valErr;
                values = insertedVals || [];
            }
        }

        return NextResponse.json({ attribute: { ...created, values } }, { status: 201 });
    } catch (error: any) {
        console.error("[API] POST /api/admin/variant-attributes error:", error);
        return NextResponse.json(
            { error: error.message || "Failed to create variant attribute" },
            { status: 500 }
        );
    }
}
