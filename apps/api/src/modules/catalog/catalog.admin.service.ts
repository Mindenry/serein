import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ilike, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { slugify, toMinor } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  inventoryMovements,
  productCategories,
  products,
  productVariants,
  serviceCategories,
  services,
  staffProfiles,
  staffServices,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { mapAdminVariant, type VariantRow } from './catalog.helpers';

@Injectable()
export class CatalogAdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  // ── Product categories ────────────────────────────────────────────────────
  async listProductCategories(actor: AuthUser) {
    const rows = await this.db
      .select({
        id: productCategories.id,
        name: productCategories.name,
        slug: productCategories.slug,
        description: productCategories.description,
        imageUrl: productCategories.imageUrl,
        sortOrder: productCategories.sortOrder,
        isActive: productCategories.isActive,
        productCount: sql<number>`(select count(*)::int from ${products} where ${products.categoryId} = ${productCategories.id})`,
      })
      .from(productCategories)
      .where(eq(productCategories.businessId, actor.businessId))
      .orderBy(asc(productCategories.sortOrder), asc(productCategories.name));
    return rows.map((row) => ({ ...row, productCount: Number(row.productCount) }));
  }

  async createProductCategory(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const slug = input.slug || slugify(input.name);
    await this.assertUniqueCategorySlug('product', actor.businessId, slug);
    const id = randomUUID();
    await this.db.insert(productCategories).values({
      id,
      businessId: actor.businessId,
      name: input.name,
      slug,
      description: input.description || null,
      imageUrl: input.imageUrl || null,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    });
    await this.audit.log({ actor, action: 'product_category.created', entityType: 'product_category', entityId: id, summary: input.name, meta });
    return { id, name: input.name, slug };
  }

  async updateProductCategory(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(productCategories)
      .where(and(eq(productCategories.id, id), eq(productCategories.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
    const slug = input.slug || existing.slug;
    if (slug !== existing.slug) await this.assertUniqueCategorySlug('product', actor.businessId, slug, id);
    await this.db
      .update(productCategories)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        slug,
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl || null } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(productCategories.id, id));
    await this.audit.log({ actor, action: 'product_category.updated', entityType: 'product_category', entityId: id, summary: input.name ?? existing.name, meta });
    return { id, ...input, slug };
  }

  async deleteProductCategory(actor: AuthUser, id: string, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(productCategories)
      .where(and(eq(productCategories.id, id), eq(productCategories.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
    const [used] = await this.db.select({ count: sql<number>`count(*)::int` }).from(products).where(eq(products.categoryId, id));
    if (Number(used?.count ?? 0) > 0) {
      throw new ConflictException({ code: 'CATEGORY_IN_USE', message: 'This category still contains products. Move or archive them first.' });
    }
    await this.db.delete(productCategories).where(eq(productCategories.id, id));
    await this.audit.log({ actor, action: 'product_category.deleted', entityType: 'product_category', entityId: id, summary: existing.name, meta });
    return { ok: true };
  }

  // ── Products ──────────────────────────────────────────────────────────────
  async listProducts(actor: AuthUser, query: { page: number; limit: number; search?: string; categoryId?: string; status?: string }) {
    const conditions = [eq(products.businessId, actor.businessId)];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(products.name, term), ilike(products.shortDescription, term))!);
    }
    if (query.categoryId) conditions.push(eq(products.categoryId, query.categoryId));
    if (query.status === 'active') conditions.push(eq(products.isActive, true));
    if (query.status === 'inactive') conditions.push(eq(products.isActive, false));
    const where = and(...conditions);
    const [rows, countRows] = await Promise.all([
      this.db
        .select({
          id: products.id,
          categoryId: products.categoryId,
          categoryName: productCategories.name,
          name: products.name,
          slug: products.slug,
          shortDescription: products.shortDescription,
          imageUrl: products.imageUrl,
          isFeatured: products.isFeatured,
          isActive: products.isActive,
          createdAt: products.createdAt,
        })
        .from(products)
        .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
        .where(where)
        .orderBy(desc(products.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db.select({ total: sql<number>`count(*)::int` }).from(products).where(where),
    ]);
    const ids = rows.map((row) => row.id);
    const variants = ids.length
      ? await this.db.select().from(productVariants).where(inArray(productVariants.productId, ids)).orderBy(asc(productVariants.name))
      : [];
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map((row) => {
        const mapped = variants.filter((variant) => variant.productId === row.id).map((variant) => mapAdminVariant(variant as VariantRow));
        const prices = mapped.map((variant) => toMinor(variant.sellingPrice));
        return {
          ...row,
          createdAt: row.createdAt.toISOString(),
          variants: mapped,
          fromPriceMinor: prices.length ? Math.min(...prices) : 0,
          totalStock: mapped.reduce((sum, variant) => sum + variant.stockQuantity, 0),
          availableStock: mapped.reduce((sum, variant) => sum + Math.max(0, variant.availableQuantity), 0),
        };
      }),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async getProduct(actor: AuthUser, id: string) {
    const rows = await this.db
      .select({ product: products, categoryName: productCategories.name })
      .from(products)
      .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
      .where(and(eq(products.id, id), eq(products.businessId, actor.businessId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    const variants = await this.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, id))
      .orderBy(asc(productVariants.name));
    return {
      ...row.product,
      categoryName: row.categoryName,
      createdAt: row.product.createdAt.toISOString(),
      updatedAt: row.product.updatedAt.toISOString(),
      variants: variants.map((variant) => mapAdminVariant(variant as VariantRow)),
    };
  }

  async createProduct(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const slug = input.slug || slugify(input.name);
    await this.assertCategory(actor.businessId, input.categoryId, 'product');
    await this.assertUniqueSlug('product', actor.businessId, slug);
    const productId = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.insert(products).values({
        id: productId,
        businessId: actor.businessId,
        categoryId: input.categoryId,
        name: input.name,
        slug,
        shortDescription: input.shortDescription,
        description: input.description,
        imageUrl: input.imageUrl || null,
        ingredients: input.ingredients || null,
        howToUse: input.howToUse || null,
        isFeatured: input.isFeatured ?? false,
        isActive: input.isActive ?? true,
      });
      for (const variant of input.variants ?? []) {
        const variantId = randomUUID();
        const stock = variant.stockQuantity ?? 0;
        await tx.insert(productVariants).values({
          id: variantId,
          productId,
          name: variant.name,
          sku: variant.sku,
          barcode: variant.barcode || null,
          costPrice: variant.costPrice,
          sellingPrice: variant.sellingPrice,
          stockQuantity: stock,
          lowStockThreshold: variant.lowStockThreshold ?? 5,
          isActive: variant.isActive ?? true,
        });
        if (stock > 0) {
          await tx.insert(inventoryMovements).values({
            id: randomUUID(),
            variantId,
            type: 'PURCHASE_IN',
            quantity: stock,
            reservedDelta: 0,
            stockBefore: 0,
            stockAfter: stock,
            reservedBefore: 0,
            reservedAfter: 0,
            referenceType: 'PRODUCT_CREATE',
            referenceId: productId,
            note: 'Opening stock recorded when the product was created',
            createdBy: actor.id,
          });
        }
      }
      await this.audit.log(
        { actor, action: 'product.created', entityType: 'product', entityId: productId, summary: input.name, after: { name: input.name, slug }, meta },
        tx,
      );
    });
    return this.getProduct(actor, productId);
  }

  async updateProduct(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    if (input.categoryId) await this.assertCategory(actor.businessId, input.categoryId, 'product');
    const slug = input.slug || existing.slug;
    if (slug !== existing.slug) await this.assertUniqueSlug('product', actor.businessId, slug, id);
    await this.db
      .update(products)
      .set({
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        slug,
        ...(input.shortDescription !== undefined ? { shortDescription: input.shortDescription } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl || null } : {}),
        ...(input.ingredients !== undefined ? { ingredients: input.ingredients || null } : {}),
        ...(input.howToUse !== undefined ? { howToUse: input.howToUse || null } : {}),
        ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(products.id, id));
    await this.audit.log({ actor, action: 'product.updated', entityType: 'product', entityId: id, summary: input.name ?? existing.name, before: { name: existing.name, isActive: existing.isActive }, after: input, meta });
    return this.getProduct(actor, id);
  }

  async createVariant(actor: AuthUser, productId: string, input: Record<string, any>, meta: RequestMeta) {
    const [product] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.businessId, actor.businessId)))
      .limit(1);
    if (!product) throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    const [skuConflict] = await this.db.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.sku, input.sku)).limit(1);
    if (skuConflict) throw new ConflictException({ code: 'SKU_IN_USE', message: `SKU ${input.sku} is already assigned to another variant.` });
    const variantId = randomUUID();
    const stock = input.stockQuantity ?? 0;
    await this.db.transaction(async (tx) => {
      await tx.insert(productVariants).values({
        id: variantId,
        productId,
        name: input.name,
        sku: input.sku,
        barcode: input.barcode || null,
        costPrice: input.costPrice,
        sellingPrice: input.sellingPrice,
        stockQuantity: stock,
        lowStockThreshold: input.lowStockThreshold ?? 5,
        isActive: input.isActive ?? true,
      });
      if (stock > 0) {
        await tx.insert(inventoryMovements).values({
          id: randomUUID(),
          variantId,
          type: 'PURCHASE_IN',
          quantity: stock,
          reservedDelta: 0,
          stockBefore: 0,
          stockAfter: stock,
          reservedBefore: 0,
          reservedAfter: 0,
          referenceType: 'VARIANT_CREATE',
          referenceId: variantId,
          note: 'Opening stock recorded when the variant was created',
          createdBy: actor.id,
        });
      }
      await this.audit.log({ actor, action: 'variant.created', entityType: 'product_variant', entityId: variantId, summary: `${product.name} — ${input.name}`, meta }, tx);
    });
    return this.getProduct(actor, productId);
  }

  async updateVariant(actor: AuthUser, variantId: string, input: Record<string, any>, meta: RequestMeta) {
    const rows = await this.db
      .select({ variant: productVariants, productName: products.name })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(productVariants.id, variantId), eq(products.businessId, actor.businessId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Variant not found.' });
    if (input.sku && input.sku !== row.variant.sku) {
      const [conflict] = await this.db
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(and(eq(productVariants.sku, input.sku), ne(productVariants.id, variantId)))
        .limit(1);
      if (conflict) throw new ConflictException({ code: 'SKU_IN_USE', message: `SKU ${input.sku} is already assigned to another variant.` });
    }
    await this.db
      .update(productVariants)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.sku !== undefined ? { sku: input.sku } : {}),
        ...(input.barcode !== undefined ? { barcode: input.barcode || null } : {}),
        ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
        ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice } : {}),
        ...(input.lowStockThreshold !== undefined ? { lowStockThreshold: input.lowStockThreshold } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(productVariants.id, variantId));
    await this.audit.log({ actor, action: 'variant.updated', entityType: 'product_variant', entityId: variantId, summary: `${row.productName} — ${input.name ?? row.variant.name}`, after: input, meta });
    return { ok: true };
  }

  // ── Service categories ────────────────────────────────────────────────────
  async listServiceCategories(actor: AuthUser) {
    const rows = await this.db
      .select({
        id: serviceCategories.id,
        name: serviceCategories.name,
        slug: serviceCategories.slug,
        description: serviceCategories.description,
        imageUrl: serviceCategories.imageUrl,
        sortOrder: serviceCategories.sortOrder,
        isActive: serviceCategories.isActive,
        serviceCount: sql<number>`(select count(*)::int from ${services} where ${services.categoryId} = ${serviceCategories.id})`,
      })
      .from(serviceCategories)
      .where(eq(serviceCategories.businessId, actor.businessId))
      .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name));
    return rows.map((row) => ({ ...row, serviceCount: Number(row.serviceCount) }));
  }

  async createServiceCategory(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const slug = input.slug || slugify(input.name);
    await this.assertUniqueCategorySlug('service', actor.businessId, slug);
    const id = randomUUID();
    await this.db.insert(serviceCategories).values({
      id,
      businessId: actor.businessId,
      name: input.name,
      slug,
      description: input.description || null,
      imageUrl: input.imageUrl || null,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    });
    await this.audit.log({ actor, action: 'service_category.created', entityType: 'service_category', entityId: id, summary: input.name, meta });
    return { id, name: input.name, slug };
  }

  async updateServiceCategory(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(serviceCategories)
      .where(and(eq(serviceCategories.id, id), eq(serviceCategories.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
    const slug = input.slug || existing.slug;
    if (slug !== existing.slug) await this.assertUniqueCategorySlug('service', actor.businessId, slug, id);
    await this.db
      .update(serviceCategories)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        slug,
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl || null } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(serviceCategories.id, id));
    await this.audit.log({ actor, action: 'service_category.updated', entityType: 'service_category', entityId: id, summary: input.name ?? existing.name, meta });
    return { id, ...input, slug };
  }

  async deleteServiceCategory(actor: AuthUser, id: string, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(serviceCategories)
      .where(and(eq(serviceCategories.id, id), eq(serviceCategories.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
    const [used] = await this.db.select({ count: sql<number>`count(*)::int` }).from(services).where(eq(services.categoryId, id));
    if (Number(used?.count ?? 0) > 0) {
      throw new ConflictException({ code: 'CATEGORY_IN_USE', message: 'This category still contains services. Move or archive them first.' });
    }
    await this.db.delete(serviceCategories).where(eq(serviceCategories.id, id));
    await this.audit.log({ actor, action: 'service_category.deleted', entityType: 'service_category', entityId: id, summary: existing.name, meta });
    return { ok: true };
  }

  // ── Services ──────────────────────────────────────────────────────────────
  async listServices(actor: AuthUser, query: { search?: string; categoryId?: string; status?: string }) {
    const conditions = [eq(services.businessId, actor.businessId)];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(services.name, term), ilike(services.shortDescription, term))!);
    }
    if (query.categoryId) conditions.push(eq(services.categoryId, query.categoryId));
    if (query.status === 'active') conditions.push(eq(services.isActive, true));
    if (query.status === 'inactive') conditions.push(eq(services.isActive, false));
    const rows = await this.db
      .select({
        id: services.id,
        categoryId: services.categoryId,
        categoryName: serviceCategories.name,
        categorySlug: serviceCategories.slug,
        name: services.name,
        slug: services.slug,
        shortDescription: services.shortDescription,
        description: services.description,
        imageUrl: services.imageUrl,
        durationMinutes: services.durationMinutes,
        bufferMinutes: services.bufferMinutes,
        price: services.price,
        depositAmount: services.depositAmount,
        isActive: services.isActive,
        isFeatured: services.isFeatured,
        assignedStaff: sql<number>`(select count(*)::int from ${staffServices} where ${staffServices.serviceId} = ${services.id})`,
      })
      .from(services)
      .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(and(...conditions))
      .orderBy(desc(services.isFeatured), asc(services.name));
    return rows.map((row) => ({ ...row, assignedStaff: Number(row.assignedStaff) }));
  }

  async getService(actor: AuthUser, id: string) {
    const rows = await this.db
      .select({ service: services, categoryName: serviceCategories.name })
      .from(services)
      .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(and(eq(services.id, id), eq(services.businessId, actor.businessId)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found.' });
    const assigned = await this.db
      .select({ staffId: staffServices.staffId })
      .from(staffServices)
      .where(eq(staffServices.serviceId, id));
    return {
      ...row.service,
      categoryName: row.categoryName,
      createdAt: row.service.createdAt.toISOString(),
      updatedAt: row.service.updatedAt.toISOString(),
      staffIds: assigned.map((item) => item.staffId),
    };
  }

  async createService(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const slug = input.slug || slugify(input.name);
    await this.assertCategory(actor.businessId, input.categoryId, 'service');
    await this.assertUniqueSlug('service', actor.businessId, slug);
    if (toMinor(input.depositAmount ?? '0.00') > toMinor(input.price)) {
      throw new BadRequestException({ code: 'INVALID_DEPOSIT', message: 'Deposit cannot exceed the service price.' });
    }
    const serviceId = randomUUID();
    const staffIds: string[] = [...new Set<string>(input.staffIds ?? [])];
    await this.assertStaff(actor.businessId, staffIds);
    await this.db.transaction(async (tx) => {
      await tx.insert(services).values({
        id: serviceId,
        businessId: actor.businessId,
        categoryId: input.categoryId,
        name: input.name,
        slug,
        shortDescription: input.shortDescription,
        description: input.description,
        imageUrl: input.imageUrl || null,
        durationMinutes: input.durationMinutes,
        bufferMinutes: input.bufferMinutes ?? 15,
        price: input.price,
        depositAmount: input.depositAmount ?? '0.00',
        isActive: input.isActive ?? true,
        isFeatured: input.isFeatured ?? false,
      });
      if (staffIds.length) {
        await tx.insert(staffServices).values(staffIds.map((staffId) => ({ staffId, serviceId })));
      }
      await this.audit.log({ actor, action: 'service.created', entityType: 'service', entityId: serviceId, summary: input.name, after: { name: input.name, price: input.price }, meta }, tx);
    });
    return this.getService(actor, serviceId);
  }

  async updateService(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(services)
      .where(and(eq(services.id, id), eq(services.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found.' });
    if (input.categoryId) await this.assertCategory(actor.businessId, input.categoryId, 'service');
    const slug = input.slug || existing.slug;
    if (slug !== existing.slug) await this.assertUniqueSlug('service', actor.businessId, slug, id);
    const nextPrice = input.price ?? existing.price;
    const nextDeposit = input.depositAmount ?? existing.depositAmount;
    if (toMinor(nextDeposit) > toMinor(nextPrice)) {
      throw new BadRequestException({ code: 'INVALID_DEPOSIT', message: 'Deposit cannot exceed the service price.' });
    }
    const staffIds: string[] | undefined = input.staffIds ? [...new Set<string>(input.staffIds)] : undefined;
    if (staffIds) await this.assertStaff(actor.businessId, staffIds);
    await this.db.transaction(async (tx) => {
      await tx
        .update(services)
        .set({
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          slug,
          ...(input.shortDescription !== undefined ? { shortDescription: input.shortDescription } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl || null } : {}),
          ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
          ...(input.bufferMinutes !== undefined ? { bufferMinutes: input.bufferMinutes } : {}),
          ...(input.price !== undefined ? { price: input.price } : {}),
          ...(input.depositAmount !== undefined ? { depositAmount: input.depositAmount } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
        })
        .where(eq(services.id, id));
      if (staffIds) {
        await tx.delete(staffServices).where(eq(staffServices.serviceId, id));
        if (staffIds.length) await tx.insert(staffServices).values(staffIds.map((staffId) => ({ staffId, serviceId: id })));
      }
      await this.audit.log({ actor, action: 'service.updated', entityType: 'service', entityId: id, summary: input.name ?? existing.name, before: { name: existing.name, price: existing.price, isActive: existing.isActive }, after: input, meta }, tx);
    });
    return this.getService(actor, id);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  private async assertCategory(businessId: string, categoryId: string, type: 'product' | 'service') {
    const found =
      type === 'product'
        ? await this.db.select({ id: productCategories.id }).from(productCategories).where(and(eq(productCategories.id, categoryId), eq(productCategories.businessId, businessId))).limit(1)
        : await this.db.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.id, categoryId), eq(serviceCategories.businessId, businessId))).limit(1);
    if (found.length === 0) {
      throw new BadRequestException({ code: 'CATEGORY_NOT_FOUND', message: 'The selected category does not exist.' });
    }
  }

  private async assertStaff(businessId: string, staffIds: string[]) {
    if (staffIds.length === 0) return;
    const found = await this.db
      .select({ id: staffProfiles.id })
      .from(staffProfiles)
      .where(and(eq(staffProfiles.businessId, businessId), inArray(staffProfiles.id, staffIds)));
    if (found.length !== staffIds.length) {
      throw new BadRequestException({ code: 'STAFF_NOT_FOUND', message: 'One or more selected staff members do not exist.' });
    }
  }

  private async assertUniqueCategorySlug(type: 'product' | 'service', businessId: string, slug: string, excludeId?: string) {
    if (!slug) throw new BadRequestException({ code: 'INVALID_SLUG', message: 'A URL slug could not be generated from that name.' });
    const conflict =
      type === 'product'
        ? await this.db
            .select({ id: productCategories.id })
            .from(productCategories)
            .where(and(eq(productCategories.businessId, businessId), eq(productCategories.slug, slug), excludeId ? ne(productCategories.id, excludeId) : sql`1=1`))
            .limit(1)
        : await this.db
            .select({ id: serviceCategories.id })
            .from(serviceCategories)
            .where(and(eq(serviceCategories.businessId, businessId), eq(serviceCategories.slug, slug), excludeId ? ne(serviceCategories.id, excludeId) : sql`1=1`))
            .limit(1);
    if (conflict.length > 0) {
      throw new ConflictException({ code: 'SLUG_IN_USE', message: `A category with the slug "${slug}" already exists.` });
    }
  }

  private async assertUniqueSlug(type: 'product' | 'service', businessId: string, slug: string, excludeId?: string) {
    if (!slug) throw new BadRequestException({ code: 'INVALID_SLUG', message: 'A URL slug could not be generated from that name.' });
    const conflict =
      type === 'product'
        ? await this.db
            .select({ id: products.id })
            .from(products)
            .where(and(eq(products.businessId, businessId), eq(products.slug, slug), excludeId ? ne(products.id, excludeId) : sql`1=1`))
            .limit(1)
        : await this.db
            .select({ id: services.id })
            .from(services)
            .where(and(eq(services.businessId, businessId), eq(services.slug, slug), excludeId ? ne(services.id, excludeId) : sql`1=1`))
            .limit(1);
    if (conflict.length > 0) {
      throw new ConflictException({ code: 'SLUG_IN_USE', message: `The slug "${slug}" is already in use. Choose a different name or slug.` });
    }
  }
}
