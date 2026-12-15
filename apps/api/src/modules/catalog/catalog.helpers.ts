import { fromMinor, toMinor } from '@serein/shared';

export interface VariantRow {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  costPrice: string;
  sellingPrice: string;
  stockQuantity: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  isActive: boolean;
}

export function mapPublicVariant(row: VariantRow) {
  const available = Math.max(0, row.stockQuantity - row.reservedQuantity);
  return {
    id: row.id,
    productId: row.productId,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode,
    sellingPrice: row.sellingPrice,
    stockQuantity: available,
    reservedQuantity: 0,
    availableQuantity: available,
    lowStockThreshold: row.lowStockThreshold,
    isActive: row.isActive,
  };
}

export function mapAdminVariant(row: VariantRow) {
  return {
    ...row,
    availableQuantity: row.stockQuantity - row.reservedQuantity,
  };
}

export function summarizeVariants(variants: VariantRow[]) {
  const active = variants.filter((v) => v.isActive);
  const pool = active.length > 0 ? active : variants;
  const prices = pool.map((v) => toMinor(v.sellingPrice));
  const fromPriceMinor = prices.length > 0 ? Math.min(...prices) : 0;
  const available = active.reduce((sum, v) => sum + Math.max(0, v.stockQuantity - v.reservedQuantity), 0);
  return {
    fromPrice: fromMinor(fromPriceMinor),
    fromPriceMinor,
    inStock: available > 0,
  };
}

export function mapProductSummary(product: Record<string, any>, variants: VariantRow[]) {
  const summary = summarizeVariants(variants);
  return {
    id: product.id,
    categoryId: product.categoryId,
    categoryName: product.categoryName ?? undefined,
    categorySlug: product.categorySlug ?? undefined,
    name: product.name,
    slug: product.slug,
    shortDescription: product.shortDescription,
    imageUrl: product.imageUrl,
    isFeatured: product.isFeatured,
    isActive: product.isActive,
    ...summary,
    createdAt: product.createdAt instanceof Date ? product.createdAt.toISOString() : product.createdAt,
  };
}

export function mapService(row: Record<string, any>, staff: Array<{ id: string; displayName: string; title: string; color: string }> = []) {
  return {
    id: row.id,
    categoryId: row.categoryId,
    categoryName: row.categoryName ?? undefined,
    categorySlug: row.categorySlug ?? undefined,
    name: row.name,
    slug: row.slug,
    shortDescription: row.shortDescription,
    description: row.description,
    imageUrl: row.imageUrl,
    durationMinutes: row.durationMinutes,
    bufferMinutes: row.bufferMinutes,
    price: row.price,
    priceMinor: toMinor(row.price),
    depositAmount: row.depositAmount,
    depositMinor: toMinor(row.depositAmount),
    isActive: row.isActive,
    isFeatured: row.isFeatured,
    staff,
  };
}
