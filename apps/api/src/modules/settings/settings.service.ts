import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { branches, businesses, businessSettings, contactMessages, testimonials } from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { CacheService } from '../../common/cache.service';
import type { AuthUser, RequestMeta } from '../../common/types';

export interface SettingDefinition {
  type: 'number' | 'string';
  default: number | string;
  min?: number;
  max?: number;
  integer?: boolean;
  maxLength?: number;
}

export const SETTING_DEFINITIONS: Record<string, SettingDefinition> = {
  membershipEarnThbPerPoint: { type: 'number', default: 100, min: 1, max: 1_000_000, integer: true },
  membershipExpireDays: { type: 'number', default: 365, min: 1, max: 3650, integer: true },
  bookingHoldMinutes: { type: 'number', default: 10, min: 1, max: 10, integer: true },
  appointmentPaymentWindowMinutes: { type: 'number', default: 30, min: 5, max: 240, integer: true },
  shippingFeeThb: { type: 'number', default: 60, min: 0, max: 10_000 },
  freeShippingThresholdThb: { type: 'number', default: 1500, min: 0, max: 1_000_000 },
  defaultLowStockThreshold: { type: 'number', default: 5, min: 0, max: 10_000, integer: true },
  bankTransferInstructions: {
    type: 'string',
    default: 'Demo only — transfer to SEREIN Studio, Bangkok Bank, account 000-0-00000-0, then upload a slip image for staff review. No real money should be sent.',
    maxLength: 2000,
  },
  bankAccountName: { type: 'string', default: 'SEREIN Studio (Demo)', maxLength: 160 },
  bankName: { type: 'string', default: 'Bangkok Bank (Demo)', maxLength: 160 },
  bankAccountNumber: { type: 'string', default: '000-0-00000-0', maxLength: 60 },
  promptpayDisplayName: { type: 'string', default: 'SEREIN Studio — DEMO', maxLength: 160 },
  pickupInstructions: {
    type: 'string',
    default: 'Collect at SEREIN Studio, Sukhumvit Soi 31, Bangkok. Bring your order number. Open daily 10:00–20:00.',
    maxLength: 1000,
  },
  storeHours: { type: 'string', default: 'Monday–Sunday · 10:00–20:00 (Asia/Bangkok)', maxLength: 300 },
  announcement: {
    type: 'string',
    default: 'Complimentary delivery on orders over ฿1,500 · Same-week appointments open',
    maxLength: 300,
  },
};

export const PUBLIC_SETTING_KEYS = [
  'shippingFeeThb',
  'freeShippingThresholdThb',
  'bankTransferInstructions',
  'bankAccountName',
  'bankName',
  'bankAccountNumber',
  'promptpayDisplayName',
  'pickupInstructions',
  'storeHours',
  'announcement',
  'membershipEarnThbPerPoint',
  'membershipExpireDays',
];

@Injectable()
export class SettingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
  ) {}

  async getAll(businessId: string): Promise<Record<string, string | number>> {
    const rows = await this.db.select().from(businessSettings).where(eq(businessSettings.businessId, businessId));
    const result: Record<string, string | number> = {};
    for (const [key, def] of Object.entries(SETTING_DEFINITIONS)) result[key] = def.default;
    for (const row of rows) {
      if (row.key in SETTING_DEFINITIONS) result[row.key] = row.value as string | number;
    }
    return result;
  }

  async getNumber(businessId: string, key: keyof typeof SETTING_DEFINITIONS): Promise<number> {
    const all = await this.getAll(businessId);
    return Number(all[key]);
  }

  async getString(businessId: string, key: keyof typeof SETTING_DEFINITIONS): Promise<string> {
    const all = await this.getAll(businessId);
    return String(all[key]);
  }

  async update(
    actor: AuthUser,
    patch: Record<string, string | number | boolean>,
    meta: RequestMeta,
  ): Promise<Record<string, string | number>> {
    const before = await this.getAll(actor.businessId);
    const normalized: Record<string, string | number> = {};
    for (const [key, raw] of Object.entries(patch)) {
      const def = SETTING_DEFINITIONS[key];
      if (!def) {
        throw new BadRequestException({ code: 'UNKNOWN_SETTING', message: `Unknown setting "${key}".` });
      }
      if (def.type === 'number') {
        const value = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(value)) {
          throw new BadRequestException({ code: 'INVALID_SETTING', message: `${key} must be a number.` });
        }
        if (def.integer && !Number.isInteger(value)) {
          throw new BadRequestException({ code: 'INVALID_SETTING', message: `${key} must be a whole number.` });
        }
        if (def.min !== undefined && value < def.min) {
          throw new BadRequestException({ code: 'INVALID_SETTING', message: `${key} must be at least ${def.min}.` });
        }
        if (def.max !== undefined && value > def.max) {
          throw new BadRequestException({ code: 'INVALID_SETTING', message: `${key} must be at most ${def.max}.` });
        }
        normalized[key] = value;
      } else {
        const value = String(raw).trim();
        if (value.length > (def.maxLength ?? 2000)) {
          throw new BadRequestException({ code: 'INVALID_SETTING', message: `${key} is too long.` });
        }
        normalized[key] = value;
      }
    }

    await this.db.transaction(async (tx) => {
      for (const [key, value] of Object.entries(normalized)) {
        await tx
          .insert(businessSettings)
          .values({ id: randomUUID(), businessId: actor.businessId, key, value, updatedBy: actor.id })
          .onConflictDoUpdate({
            target: [businessSettings.businessId, businessSettings.key],
            set: { value, updatedBy: actor.id, updatedAt: new Date() },
          });
      }
      await this.audit.log(
        {
          actor,
          action: 'settings.updated',
          entityType: 'business_settings',
          entityId: actor.businessId,
          summary: `Updated ${Object.keys(normalized).join(', ')}`,
          before,
          after: { ...before, ...normalized },
          meta,
        },
        tx,
      );
    });
    await this.cache.del('public:business');
    return this.getAll(actor.businessId);
  }

  async publicSettings(businessId: string): Promise<Record<string, string | number>> {
    const all = await this.getAll(businessId);
    const result: Record<string, string | number> = {};
    for (const key of PUBLIC_SETTING_KEYS) {
      if (key in all) result[key] = all[key];
      else result[key] = SETTING_DEFINITIONS[key].default;
    }
    return result;
  }

  async publicBusinessInfo() {
    const cached = await this.cache.get<Record<string, unknown>>('public:business');
    if (cached) return cached;
    const rows = await this.db
      .select({ business: businesses, branch: branches })
      .from(businesses)
      .leftJoin(branches, and(eq(branches.businessId, businesses.id), eq(branches.isActive, true)))
      .orderBy(asc(branches.createdAt))
      .limit(1);
    const row = rows[0];
    if (!row) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'Business is not configured.' });
    const settings = await this.publicSettings(row.business.id);
    const payload = {
      id: row.business.id,
      name: row.business.name,
      legalName: row.business.legalName,
      timezone: row.business.timezone,
      currency: row.business.currency,
      email: row.business.email,
      phone: row.business.phone,
      address: row.business.address,
      branch: row.branch
        ? {
            id: row.branch.id,
            name: row.branch.name,
            code: row.branch.code,
            address: row.branch.address,
            phone: row.branch.phone,
            email: row.branch.email,
            timezone: row.branch.timezone,
          }
        : null,
      settings,
    };
    await this.cache.set('public:business', payload, 60);
    return payload;
  }

  async bumpPublicBusinessCache(): Promise<void> {
    await this.cache.del('public:business');
  }

  // ── Testimonials ─────────────────────────────────────────────────────────
  async listTestimonials(publicOnly: boolean) {
    const base = this.db.select().from(testimonials);
    const rows = publicOnly
      ? await base.where(and(eq(testimonials.isActive, true), eq(testimonials.isFeatured, true))).orderBy(asc(testimonials.sortOrder))
      : await base.orderBy(asc(testimonials.sortOrder));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async createTestimonial(actor: AuthUser, input: Record<string, any>, meta: RequestMeta) {
    const id = randomUUID();
    await this.db.insert(testimonials).values({
      id,
      businessId: actor.businessId,
      customerName: input.customerName,
      caption: input.caption || null,
      quote: input.quote,
      rating: input.rating ?? 5,
      isFeatured: input.isFeatured ?? true,
      isActive: input.isActive ?? true,
      sortOrder: input.sortOrder ?? 0,
    });
    await this.audit.log({ actor, action: 'testimonial.created', entityType: 'testimonial', entityId: id, summary: input.customerName, meta });
    return this.listTestimonials(false).then((rows) => rows.find((r) => r.id === id));
  }

  async updateTestimonial(actor: AuthUser, id: string, input: Record<string, any>, meta: RequestMeta) {
    const [existing] = await this.db.select().from(testimonials).where(eq(testimonials.id, id)).limit(1);
    if (!existing) throw new NotFoundException({ code: 'TESTIMONIAL_NOT_FOUND', message: 'Testimonial not found.' });
    await this.db
      .update(testimonials)
      .set({
        ...(input.customerName !== undefined ? { customerName: input.customerName } : {}),
        ...(input.caption !== undefined ? { caption: input.caption || null } : {}),
        ...(input.quote !== undefined ? { quote: input.quote } : {}),
        ...(input.rating !== undefined ? { rating: input.rating } : {}),
        ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      })
      .where(eq(testimonials.id, id));
    await this.audit.log({ actor, action: 'testimonial.updated', entityType: 'testimonial', entityId: id, summary: input.customerName ?? existing.customerName, meta });
    return this.listTestimonials(false).then((rows) => rows.find((r) => r.id === id));
  }

  async deleteTestimonial(actor: AuthUser, id: string, meta: RequestMeta) {
    const [existing] = await this.db.select().from(testimonials).where(eq(testimonials.id, id)).limit(1);
    if (!existing) throw new NotFoundException({ code: 'TESTIMONIAL_NOT_FOUND', message: 'Testimonial not found.' });
    await this.db.delete(testimonials).where(eq(testimonials.id, id));
    await this.audit.log({ actor, action: 'testimonial.deleted', entityType: 'testimonial', entityId: id, summary: existing.customerName, meta });
    return { ok: true };
  }

  // ── Contact messages ─────────────────────────────────────────────────────
  async createContactMessage(input: { name: string; email: string; phone?: string; subject: string; message: string }) {
    const [business] = await this.db.select({ id: businesses.id }).from(businesses).limit(1);
    if (!business) throw new NotFoundException({ code: 'BUSINESS_NOT_FOUND', message: 'Business is not configured.' });
    const id = randomUUID();
    await this.db.insert(contactMessages).values({
      id,
      businessId: business.id,
      name: input.name,
      email: input.email,
      phone: input.phone || null,
      subject: input.subject,
      message: input.message,
    });
    return { ok: true, id };
  }

  async listContactMessages(query: { page: number; limit: number; search?: string; status?: string }) {
    const conditions = [];
    if (query.status) conditions.push(eq(contactMessages.status, query.status as 'NEW' | 'READ' | 'ARCHIVED'));
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(sql`(${contactMessages.name} ILIKE ${term} OR ${contactMessages.email} ILIKE ${term} OR ${contactMessages.subject} ILIKE ${term})`);
    }
    const where = conditions.length ? sql.join(conditions, sql` AND `) : undefined;
    const base = this.db.select().from(contactMessages);
    const countBase = this.db.select({ count: sql<number>`count(*)::int` }).from(contactMessages);
    const [rows, countRows] = await Promise.all([
      (where ? base.where(where) : base).orderBy(desc(contactMessages.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
      where ? countBase.where(where) : countBase,
    ]);
    const total = Number(countRows[0]?.count ?? 0);
    return {
      items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    };
  }

  async updateContactMessageStatus(actor: AuthUser, id: string, status: 'NEW' | 'READ' | 'ARCHIVED', meta: RequestMeta) {
    const [existing] = await this.db.select().from(contactMessages).where(eq(contactMessages.id, id)).limit(1);
    if (!existing) throw new NotFoundException({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
    await this.db.update(contactMessages).set({ status }).where(eq(contactMessages.id, id));
    await this.audit.log({ actor, action: 'contact_message.status_updated', entityType: 'contact_message', entityId: id, summary: status, meta });
    return { ok: true, status };
  }
}
