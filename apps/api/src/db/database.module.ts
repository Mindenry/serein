import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Pool } from 'pg';
import { createDatabase, DB, DB_POOL, DatabaseLifecycle, type Database } from './client';

const DB_CONNECTIONS = Symbol('DB_CONNECTIONS');

@Global()
@Module({
  providers: [
    {
      provide: DB_CONNECTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): { db: Database; pool: Pool } =>
        createDatabase(config.get<string>('DATABASE_URL')!, Number(config.get('DB_POOL_MAX') ?? 15)),
    },
    { provide: DB, inject: [DB_CONNECTIONS], useFactory: (connections: { db: Database }) => connections.db },
    { provide: DB_POOL, inject: [DB_CONNECTIONS], useFactory: (connections: { pool: Pool }) => connections.pool },
    DatabaseLifecycle,
  ],
  exports: [DB, DB_POOL],
})
export class DatabaseModule {}
