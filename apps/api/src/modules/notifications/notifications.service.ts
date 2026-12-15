import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { notifications } from '../../db/schema';

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  link?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(input: NotificationInput, client: Database | any = this.db): Promise<void> {
    await client.insert(notifications).values({
      id: randomUUID(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
    });
  }

  async list(userId: string, limit = 30) {
    const items = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(Math.min(limit, 100));
    const unread = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
    return {
      items: items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      unreadCount: Number(unread[0]?.count ?? 0),
    };
  }

  async markRead(userId: string, id: string): Promise<{ ok: true }> {
    const result = await this.db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
    if ((result.rowCount ?? 0) === 0) {
      throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found.' });
    }
    return { ok: true };
  }

  async markAllRead(userId: string): Promise<{ ok: true }> {
    await this.db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, userId));
    return { ok: true };
  }
}
