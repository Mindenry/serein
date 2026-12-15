import { Client } from 'pg';
import { loadEnv } from './load-env';

/**
 * Destructive reset. Requires explicit confirmation:
 *   pnpm db:reset -- --yes
 * Drops and recreates the PostgreSQL database named in DATABASE_URL.
 */
async function main(): Promise<void> {
  loadEnv();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset a production database.');
  }
  if (!process.argv.includes('--yes')) {
    console.error('Refusing to reset without confirmation. Re-run with: pnpm db:reset -- --yes');
    process.exit(2);
  }
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is required.');
  const parsed = new URL(raw);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DATABASE_URL must contain a simple database name.');
  if (database === 'postgres') throw new Error('Refusing to reset the default postgres maintenance database.');
  const ssl = /sslmode=require|neon\.tech/i.test(raw) ? { rejectUnauthorized: true } : undefined;
  parsed.pathname = '/postgres';
  const client = new Client({ connectionString: parsed.toString(), ssl });
  try {
    await client.connect();
    await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [database]);
    await client.query(`DROP DATABASE IF EXISTS "${database}"`);
    await client.query(`CREATE DATABASE "${database}"`);
    console.log(`Database ${database} was dropped and recreated. Run db:migrate and db:seed next.`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('Reset failed:', error);
  process.exit(1);
});
