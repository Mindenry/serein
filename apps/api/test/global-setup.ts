import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { prepareTestEnv } from './test-env';

const TABLES = [
  'businesses', 'branches', 'users', 'refresh_tokens', 'customer_profiles', 'customer_addresses',
  'staff_profiles', 'staff_services', 'staff_schedules', 'staff_breaks', 'staff_time_off',
  'service_categories', 'services', 'product_categories', 'products', 'product_variants',
  'suppliers', 'inventory_movements', 'coupons', 'coupon_redemptions', 'orders', 'order_items',
  'order_status_history', 'appointments', 'appointment_items', 'appointment_status_history',
  'booking_holds', 'payments', 'payment_audit_logs', 'refunds', 'memberships', 'rewards',
  'reward_redemptions', 'loyalty_transactions', 'notifications', 'audit_logs', 'business_settings',
  'testimonials', 'contact_messages',
];

export default async function setup(): Promise<void> {
  const env = prepareTestEnv();
  const pool = createPool({ uri: env.DATABASE_URL!, timezone: 'Z', connectionLimit: 2, multipleStatements: true });
  try {
    // Ensure the schema exists, then empty every data table while keeping migration history.
    const migratorDb = drizzle(pool);
    await migrate(migratorDb, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
    await pool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of TABLES) {
      await pool.query(`TRUNCATE TABLE \`${table}\``);
    }
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await pool.end();
  }

  const uploads = resolve(process.cwd(), env.UPLOAD_DIR ?? 'uploads-test');
  if (existsSync(uploads)) rmSync(uploads, { recursive: true, force: true });
  mkdirSync(uploads, { recursive: true });

  // Seed deterministic demo data into the freshly emptied test database.
  const seed = spawnSync('pnpm', ['exec', 'tsx', 'src/db/seed.ts'], {
    cwd: process.cwd(),
    env,
    shell: true,
    encoding: 'utf8',
  });
  if (seed.status !== 0) {
    throw new Error(`Test seed failed (exit ${seed.status}):\n${seed.stdout}\n${seed.stderr}`);
  }
}
