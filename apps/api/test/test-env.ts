import { loadEnv } from '../src/db/load-env';

/** Loads .env and forces every test process onto the isolated test database and Redis DB 1. */
export function prepareTestEnv(): NodeJS.ProcessEnv {
  loadEnv();
  const baseRedis = (process.env.REDIS_URL ?? 'redis://localhost:6379').replace(/\/\d+$/, '');
  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://serein:serein_dev@localhost:5432/serein_test',
    REDIS_URL: `${baseRedis}/1`,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'test-access-secret-at-least-32-characters-long',
    JWT_ACCESS_TTL_SECONDS: '900',
    REFRESH_TOKEN_TTL_DAYS: '7',
    COOKIE_SECURE: 'false',
    COOKIE_DOMAIN: '',
    APP_TIMEZONE: 'Asia/Bangkok',
    MAX_UPLOAD_BYTES: '4194304',
    MAINTENANCE_SECRET: 'test-maintenance-secret',
    PAYMENT_PROVIDER: 'sandbox',
    SANDBOX_PROMPTPAY_ID: '0000000000000',
    ENABLE_JOBS: 'false',
    ALLOW_SEED: 'true',
  };
  Object.assign(process.env, testEnv);
  return testEnv;
}
