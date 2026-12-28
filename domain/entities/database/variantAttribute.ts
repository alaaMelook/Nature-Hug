export interface VariantAttributeValue {
    id: number;
    attribute_id: number;
    slug: string;
    value_en: string;
    value_ar?: string | null;
    sort_order: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface VariantAttribute {
    id: number;
    slug: string;
    name_en: string;
    name_ar?: string | null;
    sort_order: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
    values?: VariantAttributeValue[];
}

export interface ProductVariantAttribute {
    id?: number;
    product_id?: number;
    attribute_id: number;
    sort_order: number;
    is_required: boolean;
    attribute?: VariantAttribute;
    /** Optional subset of value IDs selected for this product in admin UI */
    selected_value_ids?: number[];
}

export interface VariantAttributeAssignment {
    attribute_id: number;
    attribute_slug?: string;
    attribute_name_en: string;
    attribute_name_ar?: string | null;
    value_id: number;
    value_slug?: string;
    value_en: string;
    value_ar?: string | null;
}

export interface ProductAttributeGroupView {
    attribute_id: number;
    slug: string;
    name: string;
    name_en: string;
    name_ar?: string | null;
    sort_order: number;
    is_required: boolean;
    values: {
        id: number;
        slug: string;
        value: string;
        value_en: string;
        value_ar?: string | null;
        sort_order: number;
    }[];
}
