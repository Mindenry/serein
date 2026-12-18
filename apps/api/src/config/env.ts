import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_PREFIX: z.string().default('api/v1'),
  WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(15),
  /** Leave empty to run without Redis (cache disabled, reminders handled by the maintenance endpoint). */
  REDIS_URL: z.string().optional().default(''),
  MAINTENANCE_SECRET: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
  APP_TIMEZONE: z.string().default('Asia/Bangkok'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(20_971_520).default(4_194_304),
  PAYMENT_PROVIDER: z.enum(['sandbox']).default('sandbox'),
  SANDBOX_PROMPTPAY_ID: z.string().regex(/^\d{10,15}$/).default('0000000000000'),
  ALLOW_SEED: z
    .string()
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
  ENABLE_JOBS: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false'),
  /** Email delivery (Resend HTTP API). When both are empty the app runs in demo mode: links are returned to the caller instead of emailed. */
  RESEND_API_KEY: z.string().optional().default(''),
  MAIL_FROM: z.string().optional().default(''),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
