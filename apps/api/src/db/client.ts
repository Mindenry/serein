import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, MySql2Database } from 'drizzle-orm/mysql2';
import { createPool, Pool } from 'mysql2/promise';
import * as schema from './schema';

export const DB = Symbol('DB');
export const DB_POOL = Symbol('DB_POOL');

export type Database = MySql2Database<typeof schema>;

export function createDatabase(url: string, connectionLimit = 15): { db: Database; pool: Pool } {
  const pool = createPool({
    uri: url,
    timezone: 'Z',
    connectionLimit,
    waitForConnections: true,
    dateStrings: false,
    decimalNumbers: false,
  });
  const db = drizzle(pool, { schema, mode: 'default' });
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
