import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, ilike, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { auditLogs, businesses, users } from '../../db/schema';
import type { RequestMeta } from '../../common/types';

export interface AuditActor {
  id: string;
  email: string;
  businessId?: string;
}

export interface AuditEntry {
  actor?: AuditActor | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: RequestMeta;
  businessId?: string;
}

@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async log(entry: AuditEntry, client: Database | any = this.db): Promise<void> {
    let businessId = entry.businessId ?? entry.actor?.businessId;
    if (!businessId) {
      const first = await client.select({ id: businesses.id }).from(businesses).limit(1);
      businessId = first[0]?.id;
    }
    if (!businessId) {
      throw new Error('Cannot write an audit log before a business exists');
    }
    await client.insert(auditLogs).values({
      id: randomUUID(),
      businessId,
      actorId: entry.actor?.id ?? null,
      actorEmail: entry.actor?.email ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      ip: entry.meta?.ip ?? null,
      userAgent: entry.meta?.userAgent ?? null,
    });
  }

  async list(query: { page: number; limit: number; search?: string; entityType?: string; action?: string }) {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(or(ilike(auditLogs.action, term), ilike(auditLogs.actorEmail, term), ilike(auditLogs.summary, term)));
    }
    if (query.entityType) conditions.push(eq(auditLogs.entityType, query.entityType));
    if (query.action) conditions.push(eq(auditLogs.action, query.action));
    const where = conditions.length ? sql.join(conditions, sql` AND `) : undefined;

    const base = this.db
      .select({
        id: auditLogs.id,
        actorId: auditLogs.actorId,
        actorEmail: auditLogs.actorEmail,
        actorName: users.fullName,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        summary: auditLogs.summary,
        ip: auditLogs.ip,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId));
    const countBase = this.db.select({ count: sql<number>`count(*)::int` }).from(auditLogs);
    const [items, countRows] = await Promise.all([
      (where ? base.where(where) : base).orderBy(desc(auditLogs.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
      where ? countBase.where(where) : countBase,
    ]);
    return {
      items: items.map((row) => ({
        ...row,
        actorName: row.actorName ?? row.actorEmail ?? 'System',
        createdAt: row.createdAt.toISOString(),
      })),
      page: query.page,
      limit: query.limit,
      total: Number(countRows[0]?.count ?? 0),
      totalPages: Math.max(1, Math.ceil(Number(countRows[0]?.count ?? 0) / query.limit)),
    };
  }
}
