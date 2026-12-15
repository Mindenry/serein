import { createPool } from 'mysql2/promise';
import { loadEnv } from './load-env';

/**
 * Destructive reset. Requires explicit confirmation:
 *   pnpm db:reset -- --yes
 * Drops and recreates the database named in DATABASE_URL.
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
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required.');
  const parsed = new URL(url);
  const database = parsed.pathname.replace(/^\//, '');
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DATABASE_URL must contain a simple database name.');
  const pool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    timezone: 'Z',
  });
  try {
    await pool.query(`DROP DATABASE IF EXISTS \`${database}\``);
    await pool.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    console.log(`Database ${database} was dropped and recreated. Run db:migrate and db:seed next.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Reset failed:', error);
  process.exit(1);
});
