import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, exists, gte, inArray, ilike, lte, ne, or, sql } from 'drizzle-orm';
import { fromMinor, toMinor, type ProductQuery, type ServiceQuery } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  coupons,
  couponRedemptions,
  productCategories,
  products,
  productVariants,
  serviceCategories,
  services,
  staffProfiles,
  staffServices,
  users,
} from '../../db/schema';
import { mapProductSummary, mapPublicVariant, mapService, type VariantRow } from './catalog.helpers';

@Injectable()
export class CatalogPublicService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async listProductCategories() {
    const rows = await this.db
      .select({
        id: productCategories.id,
        name: productCategories.name,
        slug: productCategories.slug,
        description: productCategories.description,
        imageUrl: productCategories.imageUrl,
        sortOrder: productCategories.sortOrder,
        isActive: productCategories.isActive,
        productCount: sql<number>`(select count(*)::int from ${products} where ${products.categoryId} = ${productCategories.id} and ${products.isActive} = true)`,
      })
      .from(productCategories)
      .where(eq(productCategories.isActive, true))
      .orderBy(asc(productCategories.sortOrder), asc(productCategories.name));
    return rows.map((row) => ({ ...row, productCount: Number(row.productCount) }));
  }

  async listServiceCategories() {
    const rows = await this.db
      .select({
        id: serviceCategories.id,
        name: serviceCategories.name,
        slug: serviceCategories.slug,
        description: serviceCategories.description,
        imageUrl: serviceCategories.imageUrl,
        sortOrder: serviceCategories.sortOrder,
        isActive: serviceCategories.isActive,
        serviceCount: sql<number>`(select count(*)::int from ${services} where ${services.categoryId} = ${serviceCategories.id} and ${services.isActive} = true)`,
      })
      .from(serviceCategories)
      .where(eq(serviceCategories.isActive, true))
      .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name));
    return rows.map((row) => ({ ...row, serviceCount: Number(row.serviceCount) }));
  }

  async listProducts(query: ProductQuery) {
    const conditions = [eq(products.isActive, true), eq(productCategories.isActive, true)];
    if (query.category) conditions.push(eq(productCategories.slug, query.category));
    if (query.featured === 'true') conditions.push(eq(products.isFeatured, true));
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(products.name, term),
          ilike(products.shortDescription, term),
          ilike(products.description, term),
          exists(
            this.db
              .select({ one: sql`1` })
              .from(productVariants)
              .where(
                and(
                  eq(productVariants.productId, products.id),
                  eq(productVariants.isActive, true),
                  or(ilike(productVariants.name, term), ilike(productVariants.sku, term)),
                ),
              ),
          ),
        )!,
      );
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      const priceConds = [eq(productVariants.productId, products.id), eq(productVariants.isActive, true)];
      if (query.minPrice !== undefined) priceConds.push(gte(productVariants.sellingPrice, fromMinor(toMinor(query.minPrice))));
      if (query.maxPrice !== undefined) priceConds.push(lte(productVariants.sellingPrice, fromMinor(toMinor(query.maxPrice))));
      conditions.push(exists(this.db.select({ one: sql`1` }).from(productVariants).where(and(...priceConds))));
    }
    const where = and(...conditions);
    const minPriceSql = sql<string>`(select min(${productVariants.sellingPrice}) from ${productVariants} where ${productVariants.productId} = ${products.id} and ${productVariants.isActive} = true)`;
    const orderBy = {
      newest: [desc(products.createdAt)],
      price_asc: [sql`${minPriceSql} asc`],
      price_desc: [sql`${minPriceSql} desc`],
      name_asc: [asc(products.name)],
      featured: [desc(products.isFeatured), desc(products.createdAt)],
    }[query.sort];

    const [rows, countRows] = await Promise.all([
      this.db
        .select({
          id: products.id,
          categoryId: products.categoryId,
          categoryName: productCategories.name,
          categorySlug: productCategories.slug,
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
        .orderBy(...orderBy)
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(products)
        .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
        .where(where),
    ]);

    const ids = rows.map((row) => row.id);
    const variantRows = ids.length
      ? await this.db
          .select()
          .from(productVariants)
          .where(and(inArray(productVariants.productId, ids), eq(productVariants.isActive, true)))
          .orderBy(asc(productVariants.sellingPrice))
      : [];
    const items = rows.map((row) =>
      mapProductSummary(
        row,
        variantRows.filter((variant) => variant.productId === row.id),
      ),
    );
    const total = Number(countRows[0]?.total ?? 0);
    return { items, page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) };
  }

  async getProductBySlug(slug: string) {
    const rows = await this.db
      .select({
        product: products,
        categoryName: productCategories.name,
        categorySlug: productCategories.slug,
      })
      .from(products)
      .innerJoin(productCategories, eq(productCategories.id, products.categoryId))
      .where(and(eq(products.slug, slug), eq(products.isActive, true), eq(productCategories.isActive, true)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });

    const variants = await this.db
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.productId, row.product.id), eq(productVariants.isActive, true)))
      .orderBy(asc(productVariants.sellingPrice));

    const relatedRows = await this.db
      .select({
        id: products.id,
        categoryId: products.categoryId,
        categoryName: productCategories.name,
        categorySlug: productCategories.slug,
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
      .where(
        and(
          eq(products.categoryId, row.product.categoryId),
          eq(products.isActive, true),
          ne(products.id, row.product.id),
        ),
      )
      .limit(4);
    const relatedIds = relatedRows.map((item) => item.id);
    const relatedVariants = relatedIds.length
      ? await this.db
          .select()
          .from(productVariants)
          .where(and(inArray(productVariants.productId, relatedIds), eq(productVariants.isActive, true)))
      : [];

    const summary = mapProductSummary(
      { ...row.product, categoryName: row.categoryName, categorySlug: row.categorySlug },
      variants,
    );
    return {
      ...summary,
      description: row.product.description,
      ingredients: row.product.ingredients,
      howToUse: row.product.howToUse,
      variants: variants.map((variant) => mapPublicVariant(variant as VariantRow)),
      related: relatedRows.map((item) =>
        mapProductSummary(
          item,
          relatedVariants.filter((variant) => variant.productId === item.id),
        ),
      ),
    };
  }

  async listServices(query: ServiceQuery) {
    const conditions = [eq(services.isActive, true), eq(serviceCategories.isActive, true)];
    if (query.category) conditions.push(eq(serviceCategories.slug, query.category));
    if (query.featured === 'true') conditions.push(eq(services.isFeatured, true));
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(services.name, term), ilike(services.shortDescription, term), ilike(services.description, term))!);
    }
    const orderBy = {
      featured: [desc(services.isFeatured), asc(services.price)],
      price_asc: [asc(services.price)],
      price_desc: [desc(services.price)],
      duration_asc: [asc(services.durationMinutes)],
      name_asc: [asc(services.name)],
    }[query.sort];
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
      })
      .from(services)
      .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(and(...conditions))
      .orderBy(...orderBy);
    return rows.map((row) => mapService(row));
  }

  async getServiceBySlug(slug: string) {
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
      })
      .from(services)
      .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(and(eq(services.slug, slug), eq(services.isActive, true), eq(serviceCategories.isActive, true)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'SERVICE_NOT_FOUND', message: 'Service not found.' });
    const staff = await this.db
      .select({
        id: staffProfiles.id,
        displayName: staffProfiles.displayName,
        title: staffProfiles.title,
        color: staffProfiles.color,
      })
      .from(staffServices)
      .innerJoin(staffProfiles, eq(staffProfiles.id, staffServices.staffId))
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .where(
        and(
          eq(staffServices.serviceId, row.id),
          eq(staffProfiles.isActive, true),
          eq(staffProfiles.isBookable, true),
          eq(users.isActive, true),
        ),
      )
      .orderBy(asc(staffProfiles.displayName));
    return mapService(row, staff);
  }

  async listPublicPromotions() {
    const now = new Date();
    const rows = await this.db
      .select({
        id: coupons.id,
        code: coupons.code,
        name: coupons.name,
        description: coupons.description,
        type: coupons.type,
        value: coupons.value,
        minSpend: coupons.minSpend,
        maxDiscount: coupons.maxDiscount,
        scope: coupons.scope,
        endsAt: coupons.endsAt,
        membershipOnly: coupons.membershipOnly,
        usageLimit: coupons.usageLimit,
        perCustomerLimit: coupons.perCustomerLimit,
        redeemed: sql<number>`(select count(*)::int from ${couponRedemptions} where ${couponRedemptions.couponId} = ${coupons.id})`,
      })
      .from(coupons)
      .where(and(eq(coupons.isActive, true), lte(coupons.startsAt, now), gte(coupons.endsAt, now)))
      .orderBy(desc(coupons.createdAt));
    return rows
      .filter((row) => row.usageLimit === null || Number(row.redeemed) < row.usageLimit)
      .map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        type: row.type,
        value: row.value,
        minSpend: row.minSpend,
        maxDiscount: row.maxDiscount,
        scope: row.scope,
        endsAt: row.endsAt.toISOString(),
        membershipOnly: row.membershipOnly,
      }));
  }
}
