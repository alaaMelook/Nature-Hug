import type { VariantAttributeAssignment } from "./variantAttribute";

export interface ProductVariant {
    id: number;
    product_id: number;
    name_en: string;
    name_ar?: string;
    price?: number;
    stock?: number;
    discount?: number;
    description_en?: string;
    description_ar?: string;
    type_en?: string;
    type_ar?: string;
    size?: string;
    fragrance?: string;
    image?: string;
    gallery: string[];
    slug?: string;
    sku?: string | null;
    is_available?: boolean;
    is_visible?: boolean;
    show_in_listing?: boolean;
    combination_key?: string | null;
    attribute_values?: VariantAttributeAssignment[];
    created_at: string;
    updated_at?: string;
}
