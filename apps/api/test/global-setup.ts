import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { prepareTestEnv } from './test-env';

const TABLES = [
  'businesses', 'branches', 'users', 'refresh_tokens', 'auth_tokens', 'customer_profiles', 'customer_addresses',
  'staff_profiles', 'staff_services', 'staff_schedules', 'staff_breaks', 'staff_time_off',
  'service_categories', 'services', 'product_categories', 'products', 'product_variants',
  'suppliers', 'inventory_movements', 'coupons', 'coupon_redemptions', 'orders', 'order_items',
  'order_status_history', 'appointments', 'appointment_items', 'appointment_status_history',
  'booking_holds', 'payments', 'payment_audit_logs', 'refunds', 'memberships', 'rewards',
  'reward_redemptions', 'loyalty_transactions', 'notifications', 'audit_logs', 'business_settings',
  'testimonials', 'contact_messages', 'reviews',
];

export default async function setup(): Promise<void> {
  const env = prepareTestEnv();
  const url = env.DATABASE_URL!;
  const ssl = /sslmode=require|neon\.tech/i.test(url) ? { rejectUnauthorized: true } : undefined;
  const pool = new Pool({ connectionString: url, max: 2, ssl });
  try {
    // Ensure the schema exists, then empty every data table while keeping migration history.
    const migratorDb = drizzle(pool);
    await migrate(migratorDb, { migrationsFolder: resolve(process.cwd(), 'drizzle') });
    await pool.query(`TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    await pool.end();
  }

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
