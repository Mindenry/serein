import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client';
import { loadEnv } from './load-env';

async function main(): Promise<void> {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required to run migrations.');
  const { db, pool } = createDatabase(url, 5);
  try {
    await migrate(db, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
    console.log(`Migrations applied to ${url.replace(/:\/\/[^@]+@/, '://***@')}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
