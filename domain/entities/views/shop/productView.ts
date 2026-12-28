import type { VariantAttributeAssignment } from "../../database/variantAttribute";

export interface ProductView {
    id: number;
    variant_id: number;
    name: string;            // from variant.name_en or product.name_en
    description: string | null;    // from variant.description_en or product.description_en
    price: number;          // from variant.price or product.price
    stock: number;
    discount: number | null;
    image: string | null;
    category_name: string | null; // Primary category (legacy)
    category_names?: string[]; // All category names (for multi-category support)
    skin_type: string;
    slug: string;
    product_type: string;
    created_at: string;
    avg_rating: number;
    product_id?: number; // Added for junction table queries
    original_price?: number | null;
}

export interface CartItem extends ProductView {
    quantity: number;
    selected_variants?: any;
    /** Selected SKU for variant combinations */
    sku?: string | null;
    /** Selected multi-attribute values for regular products */
    variant_attributes?: VariantAttributeAssignment[] | null;
    /** Pre-formatted combination label (e.g., "Lavender / 100ml") */
    variant_label?: string | null;
}