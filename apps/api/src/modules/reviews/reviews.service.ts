import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { ReviewAdminQuery, ReviewCreateInput, ReviewListQuery, ReviewPatchInput } from '@serein/shared';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { appointments, orderItems, orders, products, reviews, services, users } from '../../db/schema';
import type { AuthUser } from '../../common/types';

/* Response shapes mirror `@serein/types` on the web side; this package does not depend on it. */
export interface ReviewPublic {
  id: string;
  rating: number;
  comment: string;
  customerName: string;
  createdAt: string;
}

export interface ReviewSummary {
  average: number;
  count: number;
  /** Index 0 = 1 star … index 4 = 5 stars. */
  distribution: [number, number, number, number, number];
}

export interface ReviewListResponse {
  summary: ReviewSummary;
  items: ReviewPublic[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MyReview {
  id: string;
  targetType: 'PRODUCT' | 'SERVICE';
  targetId: string;
  targetName: string;
  rating: number;
  comment: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  updatedAt: string;
}

export interface AdminReview extends MyReview {
  customerName: string;
  moderatedAt: string | null;
}

export interface ReviewActionResponse {
  review: MyReview;
}

export interface AdminReviewActionResponse {
  review: AdminReview;
}

export interface AdminReviewListResponse {
  items: AdminReview[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Public display name: first name plus the initial of the next word, e.g. "Pimchanok R.". */
export function maskName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'A guest';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0]}.`;
}

function toMyReview(row: typeof reviews.$inferSelect): MyReview {
  return {
    id: row.id,
    targetType: row.targetType,
    targetId: row.targetId,
    targetName: row.targetName,
    rating: row.rating,
    comment: row.comment,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class ReviewsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Approved reviews for one product or service, newest first, with the aggregate summary. */
  async listPublic(query: ReviewListQuery): Promise<ReviewListResponse> {
    const { targetType, targetId, page, limit } = query;
    const approved = and(
      eq(reviews.targetType, targetType),
      eq(reviews.targetId, targetId),
      eq(reviews.status, 'APPROVED'),
    );

    const [summaryRow] = await this.db
      .select({
        total: count(),
        average: sql<string | null>`coalesce(avg(${reviews.rating}), null)`,
        s1: sql<number>`coalesce(sum(case when ${reviews.rating} = 1 then 1 else 0 end), 0)`,
        s2: sql<number>`coalesce(sum(case when ${reviews.rating} = 2 then 1 else 0 end), 0)`,
        s3: sql<number>`coalesce(sum(case when ${reviews.rating} = 3 then 1 else 0 end), 0)`,
        s4: sql<number>`coalesce(sum(case when ${reviews.rating} = 4 then 1 else 0 end), 0)`,
        s5: sql<number>`coalesce(sum(case when ${reviews.rating} = 5 then 1 else 0 end), 0)`,
      })
      .from(reviews)
      .where(approved);

    const rows = await this.db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
        fullName: users.fullName,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.customerId))
      .where(approved)
      .orderBy(desc(reviews.createdAt), desc(reviews.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const total = summaryRow?.total ?? 0;
    const summary: ReviewSummary = {
      average: summaryRow?.average ? Math.round(Number(summaryRow.average) * 10) / 10 : 0,
      count: total,
      distribution: [
        Number(summaryRow?.s1 ?? 0),
        Number(summaryRow?.s2 ?? 0),
        Number(summaryRow?.s3 ?? 0),
        Number(summaryRow?.s4 ?? 0),
        Number(summaryRow?.s5 ?? 0),
      ],
    };

    const items: ReviewPublic[] = rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      customerName: maskName(row.fullName),
      createdAt: row.createdAt.toISOString(),
    }));

    return { summary, items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  /** Create a review after a completed purchase or visit. Lands in PENDING. */
  async createForUser(user: AuthUser, input: ReviewCreateInput): Promise<ReviewActionResponse> {
    const targetName = await this.resolveTargetName(input.targetType, input.targetId);
    const eligible =
      input.targetType === 'PRODUCT'
        ? await this.hasCompletedOrderProduct(user.id, input.targetId)
        : await this.hasCompletedAppointmentService(user.id, input.targetId);
    if (!eligible) {
      throw new ForbiddenException({ code: 'NOT_ELIGIBLE', message: 'Reviews open after a completed purchase or visit.' });
    }

    const existing = await this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.customerId, user.id), eq(reviews.targetType, input.targetType), eq(reviews.targetId, input.targetId)))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException({ code: 'ALREADY_REVIEWED', message: 'You have already reviewed this.' });
    }

    const [row] = await this.db
      .insert(reviews)
      .values({
        id: randomUUID(),
        businessId: user.businessId,
        customerId: user.id,
        targetType: input.targetType,
        targetId: input.targetId,
        targetName,
        rating: input.rating,
        comment: input.comment,
        status: 'PENDING',
      })
      .returning();
    return { review: toMyReview(row) };
  }

  /** Rewrite your own review; any edit returns it to moderation. */
  async updateOwn(user: AuthUser, id: string, patch: ReviewPatchInput): Promise<ReviewActionResponse> {
    const [existing] = await this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.id, id), eq(reviews.customerId, user.id)))
      .limit(1);
    if (!existing) throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'This review does not exist.' });

    const [row] = await this.db
      .update(reviews)
      .set({
        ...(patch.rating !== undefined ? { rating: patch.rating } : {}),
        ...(patch.comment !== undefined ? { comment: patch.comment } : {}),
        status: 'PENDING',
        moderatedBy: null,
        moderatedAt: null,
      })
      .where(eq(reviews.id, id))
      .returning();
    return { review: toMyReview(row) };
  }

  /** Every review the caller has written, newest first. */
  async listMine(user: AuthUser): Promise<{ items: MyReview[] }> {
    const rows = await this.db
      .select()
      .from(reviews)
      .where(eq(reviews.customerId, user.id))
      .orderBy(desc(reviews.createdAt), desc(reviews.id));
    return { items: rows.map(toMyReview) };
  }

  /** Moderation queue for staff: every review with its author, filterable by status and target. */
  async listAdmin(query: ReviewAdminQuery): Promise<AdminReviewListResponse> {
    const { status, targetType, page, limit } = query;
    const where = and(
      status ? eq(reviews.status, status) : undefined,
      targetType ? eq(reviews.targetType, targetType) : undefined,
    );

    const [totalRow] = await this.db.select({ total: count() }).from(reviews).where(where);
    const rows = await this.db
      .select({
        id: reviews.id,
        targetType: reviews.targetType,
        targetId: reviews.targetId,
        targetName: reviews.targetName,
        rating: reviews.rating,
        comment: reviews.comment,
        status: reviews.status,
        createdAt: reviews.createdAt,
        updatedAt: reviews.updatedAt,
        moderatedAt: reviews.moderatedAt,
        fullName: users.fullName,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.customerId))
      .where(where)
      .orderBy(desc(reviews.createdAt), desc(reviews.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const items: AdminReview[] = rows.map((row) => ({
      id: row.id,
      targetType: row.targetType,
      targetId: row.targetId,
      targetName: row.targetName,
      rating: row.rating,
      comment: row.comment,
      status: row.status,
      customerName: row.fullName,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      moderatedAt: row.moderatedAt ? row.moderatedAt.toISOString() : null,
    }));

    return { items, page, limit, total: totalRow?.total ?? 0, totalPages: Math.max(1, Math.ceil((totalRow?.total ?? 0) / limit)) };
  }

  /** Approve or reject a review; the decision stamps the moderator and the time. */
  async moderate(user: AuthUser, id: string, status: 'APPROVED' | 'REJECTED'): Promise<AdminReviewActionResponse> {
    const [existing] = await this.db.select({ id: reviews.id }).from(reviews).where(eq(reviews.id, id)).limit(1);
    if (!existing) throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'This review does not exist.' });

    const [row] = await this.db
      .update(reviews)
      .set({ status, moderatedBy: user.id, moderatedAt: new Date() })
      .where(eq(reviews.id, id))
      .returning();
    const [author] = await this.db.select({ fullName: users.fullName }).from(users).where(eq(users.id, row.customerId)).limit(1);

    return {
      review: {
        ...toMyReview(row),
        customerName: author?.fullName ?? 'A guest',
        moderatedAt: row.moderatedAt ? row.moderatedAt.toISOString() : null,
      },
    };
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db.delete(reviews).where(eq(reviews.id, id)).returning({ id: reviews.id });
    if (deleted.length === 0) throw new NotFoundException({ code: 'REVIEW_NOT_FOUND', message: 'This review does not exist.' });
  }

  private async resolveTargetName(targetType: 'PRODUCT' | 'SERVICE', targetId: string): Promise<string> {
    const rows =
      targetType === 'PRODUCT'
        ? await this.db.select({ name: products.name }).from(products).where(eq(products.id, targetId)).limit(1)
        : await this.db.select({ name: services.name }).from(services).where(eq(services.id, targetId)).limit(1);
    if (rows.length === 0) throw new NotFoundException({ code: 'TARGET_NOT_FOUND', message: 'That item is no longer available.' });
    return rows[0].name;
  }

  private async hasCompletedOrderProduct(customerId: string, productId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(and(eq(orders.customerId, customerId), eq(orders.status, 'COMPLETED'), eq(orderItems.productId, productId)))
      .limit(1);
    return rows.length > 0;
  }

  private async hasCompletedAppointmentService(customerId: string, serviceId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: appointments.id })
      .from(appointments)
      .where(and(eq(appointments.customerId, customerId), eq(appointments.status, 'COMPLETED'), eq(appointments.serviceId, serviceId)))
      .limit(1);
    return rows.length > 0;
  }
}
