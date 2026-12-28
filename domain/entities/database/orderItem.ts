import type { VariantAttributeAssignment } from "./variantAttribute";

export interface OrderItem {
    id: number;
    order_id: number;
    product_id: number;
    variant_id: number | null;
    quantity: number;
    unit_price: number;
    discount: number | null;
    total: number;
    sku_snapshot?: string | null;
    variant_attributes_snapshot?: VariantAttributeAssignment[] | null;
    created_at: string;
}
