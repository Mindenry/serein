import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { fromMinor, toMinor } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import {
  inventoryMovements,
  productCategories,
  products,
  productVariants,
  suppliers,
  users,
} from '../../db/schema';
import type { AuthUser, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async listInventory(
    actor: AuthUser,
    query: { page: number; limit: number; search?: string; lowStock?: string; categoryId?: string },
  ) {
    const conditions = [eq(products.businessId, actor.businessId)];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(products.name, term), ilike(productVariants.name, term), ilike(productVariants.sku, term), ilike(productVariants.barcode, term))!);
    }
    if (query.categoryId) conditions.push(eq(products.categoryId, query.categoryId));
    if (query.lowStock === 'true') {
      conditions.push(sql`(${productVariants.stockQuantity} - ${productVariants.reservedQuantity}) <= ${productVariants.lowStockThreshold}`);
    }
    const where = and(...conditions);
    const base = this.db
      .select({
        variant: productVariants,
        productName: products.name,
        productSlug: products.slug,
        imageUrl: products.imageUrl,
        categoryName: productCategories.name,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(productCategories, eq(productCategories.id, products.categoryId));
    const countBase = this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId));
    const [rows, countRows] = await Promise.all([
      base.where(where).orderBy(asc(products.name), asc(productVariants.name)).limit(query.limit).offset((query.page - 1) * query.limit),
      countBase.where(where),
    ]);
    const items = rows.map(({ variant, ...rest }) => {
      const available = variant.stockQuantity - variant.reservedQuantity;
      return {
        ...variant,
        ...rest,
        variantName: variant.name,
        availableQuantity: available,
        stockValueMinor: toMinor(variant.costPrice) * variant.stockQuantity,
        isLowStock: available <= variant.lowStockThreshold,
      };
    });
    const total = Number(countRows[0]?.total ?? 0);
    return { items, page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) };
  }

  async listMovements(actor: AuthUser, query: { page: number; limit: number; variantId?: string; type?: string; search?: string }) {
    const conditions = [eq(products.businessId, actor.businessId)];
    if (query.variantId) conditions.push(eq(inventoryMovements.variantId, query.variantId));
    if (query.type) conditions.push(sql`${inventoryMovements.type} = ${query.type}`);
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(products.name, term), ilike(productVariants.name, term), ilike(productVariants.sku, term), ilike(inventoryMovements.note, term))!);
    }
    const where = and(...conditions);
    const base = this.db
      .select({
        movement: inventoryMovements,
        productName: products.name,
        variantName: productVariants.name,
        sku: productVariants.sku,
        createdByName: users.fullName,
      })
      .from(inventoryMovements)
      .innerJoin(productVariants, eq(productVariants.id, inventoryMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .leftJoin(users, eq(users.id, inventoryMovements.createdBy));
    const countBase = this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(inventoryMovements)
      .innerJoin(productVariants, eq(productVariants.id, inventoryMovements.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId));
    const [rows, countRows] = await Promise.all([
      base.where(where).orderBy(desc(inventoryMovements.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
      countBase.where(where),
    ]);
    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map(({ movement, ...rest }) => ({ ...movement, ...rest, createdAt: movement.createdAt.toISOString() })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async adjust(
    actor: AuthUser,
    variantId: string,
    input: { type: 'PURCHASE_IN' | 'RETURN_IN' | 'ADJUSTMENT'; quantity: number; note: string; unitCost?: string; supplierId?: string | null },
    meta: RequestMeta,
  ) {
    if ((input.type === 'PURCHASE_IN' || input.type === 'RETURN_IN') && input.quantity <= 0) {
      throw new BadRequestException({ code: 'INVALID_QUANTITY', message: 'Purchase and return movements require a positive quantity.' });
    }
    if (input.type === 'PURCHASE_IN' && input.supplierId) {
      const [supplier] = await this.db
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.businessId, actor.businessId)))
        .limit(1);
      if (!supplier) throw new BadRequestException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found.' });
    }

    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ variant: productVariants, productName: products.name })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .where(and(eq(productVariants.id, variantId), eq(products.businessId, actor.businessId)))
        .for('update');
      const row = rows[0];
      if (!row) throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Inventory item not found.' });
      const before = row.variant.stockQuantity;
      const after = before + input.quantity;
      if (after < 0) {
        throw new ConflictException({
          code: 'NEGATIVE_STOCK',
          message: `Adjustment would make stock negative (${before} available on hand, requested ${input.quantity}).`,
        });
      }
      await tx
        .update(productVariants)
        .set({
          stockQuantity: after,
          ...(input.type === 'PURCHASE_IN' && input.unitCost ? { costPrice: input.unitCost } : {}),
        })
        .where(eq(productVariants.id, variantId));
      const movementId = randomUUID();
      await tx.insert(inventoryMovements).values({
        id: movementId,
        variantId,
        type: input.type,
        quantity: input.quantity,
        reservedDelta: 0,
        stockBefore: before,
        stockAfter: after,
        reservedBefore: row.variant.reservedQuantity,
        reservedAfter: row.variant.reservedQuantity,
        referenceType: 'MANUAL_ADJUSTMENT',
        referenceId: movementId,
        note: input.note,
        supplierId: input.type === 'PURCHASE_IN' ? (input.supplierId ?? null) : null,
        createdBy: actor.id,
      });
      await this.audit.log(
        {
          actor,
          action: 'inventory.adjusted',
          entityType: 'product_variant',
          entityId: variantId,
          summary: `${row.productName} — ${row.variant.name}: ${input.type} ${input.quantity > 0 ? '+' : ''}${input.quantity} (${before} → ${after})`,
          before: { stockQuantity: before },
          after: { stockQuantity: after, type: input.type, note: input.note },
          meta,
        },
        tx,
      );
      return {
        variantId,
        type: input.type,
        quantity: input.quantity,
        stockBefore: before,
        stockAfter: after,
        availableQuantity: after - row.variant.reservedQuantity,
        stockValueMinor: toMinor(row.variant.costPrice) * after,
        unitCostDisplay: fromMinor(toMinor(row.variant.costPrice)),
      };
    });
  }

  async listSuppliers(actor: AuthUser) {
    return this.db.select().from(suppliers).where(eq(suppliers.businessId, actor.businessId)).orderBy(asc(suppliers.name));
  }

  async createSupplier(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const id = randomUUID();
    await this.db.insert(suppliers).values({
      id,
      businessId: actor.businessId,
      name: input.name,
      contactName: input.contactName || null,
      email: input.email || null,
      phone: input.phone || null,
      address: input.address || null,
      notes: input.notes || null,
      isActive: input.isActive ?? true,
    });
    await this.audit.log({ actor, action: 'supplier.created', entityType: 'supplier', entityId: id, summary: input.name, meta });
    return { id, ...input };
  }

  async updateSupplier(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.businessId, actor.businessId)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'SUPPLIER_NOT_FOUND', message: 'Supplier not found.' });
    await this.db
      .update(suppliers)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactName !== undefined ? { contactName: input.contactName || null } : {}),
        ...(input.email !== undefined ? { email: input.email || null } : {}),
        ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
        ...(input.address !== undefined ? { address: input.address || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(suppliers.id, id));
    await this.audit.log({ actor, action: 'supplier.updated', entityType: 'supplier', entityId: id, summary: input.name ?? existing.name, meta });
    return { id, ...input };
  }
}
