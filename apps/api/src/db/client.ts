import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export const DB = Symbol('DB');
export const DB_POOL = Symbol('DB_POOL');

export type Database = NodePgDatabase<typeof schema>;

export function createDatabase(url: string, connectionLimit = 15): { db: Database; pool: Pool } {
  const needsSsl = /sslmode=require|neon\.tech/i.test(url) && !/sslmode=disable/i.test(url);
  const pool = new Pool({
    connectionString: url,
    max: connectionLimit,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: true,
    ssl: needsSsl ? { rejectUnauthorized: true } : undefined,
  });
  // Idle client errors (for example a dropped database connection) must not crash the process.
  pool.on('error', () => undefined);
  const db = drizzle(pool, { schema });
  return { db, pool };
}

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

export { ConfigService };
