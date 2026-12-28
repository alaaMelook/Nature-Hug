// src/domain/entities/views/ProductDetailView.ts

import { FAQs } from "../../database/faq";
import type {
    ProductAttributeGroupView,
    VariantAttributeAssignment,
} from "../../database/variantAttribute";

export interface ProductDetailView {

    product_id: number;
    variant_id?: number;
    name: string;
    description?: string | null;
    price: number;
    stock: number;
    discount?: number | null;
    image?: string | null;

    category_name?: string | null;
    skin_type?: string | null;
    type?: string | null
    slug?: string | null;
    product_type?: string | null;
    highlight?: string | null;
    faq?: FAQs;
    created_at: string;
    gallery: string[];

    /** Multi-attribute definitions applicable to this product */
    attributes?: ProductAttributeGroupView[];
    variants: ProductVariantView[];


    reviews: ProductReviewView[];
    materials: ProductMaterialView[];


    avg_rating: number;
}

/** Embedded review objects from JSONB aggregation */
export interface ProductReviewView {
    id: number;
    rating: number;
    comment?: string | null;
    created_at: string;
    customer_name: string | null;
    customer_governorate: string | null;
    customer_id?: number; // For identifying user's own reviews
    images?: string[]; // Review image URLs
    status?: 'pending' | 'approved' | 'rejected' | string; // Review moderation status
    is_anonymous?: boolean;
}

/**

 /** Embedded materials objects from JSONB aggregation */
export interface ProductMaterialView {
    id: number;
    material_name: string;
    grams_used: number;
    measurement_unit: string;
    material_type?: string | null;
}

export interface ProductVariantView {
    id: number;
    name: string;
    name_en?: string;
    name_ar?: string;
    description?: string | null;
    price: number;
    stock: number;
    discount?: number | null;
    slug: string;
    type: string;
    sku?: string | null;
    image?: string | null;
    gallery?: string[];
    is_available?: boolean;
    is_visible?: boolean;
    combination_key?: string | null;
    attribute_values?: VariantAttributeAssignment[];
}
