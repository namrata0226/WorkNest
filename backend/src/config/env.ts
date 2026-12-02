import { z } from 'zod';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : v === 'true' || v === '1'));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
  /** Both default to this deployment's own address on Vercel, and to the local app otherwise. */
  CORS_ORIGINS: z.string().optional(),
  APP_URL: z.union([z.literal(''), z.string().url()]).optional(),
  COOKIE_SECURE: z.string().optional(),
  COOKIE_DOMAIN: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(4),
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
  CLAMAV_REQUIRED: bool(false),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('WorkNest <no-reply@example.com>'),
  EMAIL_REDIRECT_TO: z.union([z.literal(''), z.string().email('EMAIL_REDIRECT_TO must be an email address')]).optional(),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  FIELD_ENCRYPTION_KEY: z.union([z.literal(''), z.string().regex(/^[0-9a-f]{64}$/, 'FIELD_ENCRYPTION_KEY must be 64 hexadecimal characters')]).optional(),
  /** When set, API requests must carry it in X-Origin-Secret, so only the Vercel proxy can reach the API. */
  ORIGIN_SECRET: z.string().optional(),
  /** On Vercel, scheduled jobs call /api/cron/* with this as a Bearer token. Vercel sends it automatically. */
  CRON_SECRET: z.string().optional(),
  MS_TENANT_ID: z.string().optional(),
  MS_CLIENT_ID: z.string().optional(),
  MS_CLIENT_SECRET: z.string().optional(),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_SENSITIVE_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(3000),
  JOBS_ENABLED: bool(true),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${lines}`);
}

const data = parsed.data;
const isProd = data.NODE_ENV === 'production';

if (isProd && /change[-_]?me|dev[-_]only/i.test(data.JWT_ACCESS_SECRET)) {
  throw new Error('JWT_ACCESS_SECRET still holds a placeholder value; set a random secret in production');
}

if (isProd && data.EMAIL_REDIRECT_TO) {
  throw new Error('EMAIL_REDIRECT_TO sends every employee\'s email to one inbox and is for testing only; remove it in production');
}

if (isProd && data.COOKIE_SECURE === 'false') {
  throw new Error('COOKIE_SECURE=false sends session cookies over plain HTTP; remove it in production');
}

/**
 * Vercel tells each deployment its own address: production gets the project's production domain,
 * every other deployment gets its branch address, which stays the same across pushes to that branch.
 */
const vercelHost = process.env.VERCEL_ENV === 'production'
  ? process.env.VERCEL_PROJECT_PRODUCTION_URL
  : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
const appUrl = (data.APP_URL || (vercelHost ? `https://${vercelHost}` : 'http://localhost:5173')).replace(/\/+$/, '');
const ownOrigins = [appUrl, ...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean).map((h) => `https://${h}`)];

export const env = {
  ...data,
  APP_URL: appUrl,
  CORS_ORIGINS: data.CORS_ORIGINS || ownOrigins.join(','),
  isProd,
  isTest: data.NODE_ENV === 'test',
  corsOrigins: [...new Set((data.CORS_ORIGINS || ownOrigins.join(',')).split(',').map((o) => o.trim()).filter(Boolean))],
  cookieSecure: data.COOKIE_SECURE === undefined || data.COOKIE_SECURE === '' ? isProd : data.COOKIE_SECURE === 'true',
};

/**
 * Production settings whose absence quietly switches a protection off. Logged loudly at start-up,
 * not fatal, so a missing optional service does not take the whole site down.
 */
export function productionConfigWarnings(e: typeof env = env, onVercel = Boolean(process.env.VERCEL)): string[] {
  if (!e.isProd) return [];
  const warnings: string[] = [];
  if (!e.SMTP_HOST) warnings.push('SMTP_HOST is not set: sign-in codes, password resets and notifications cannot be emailed, so nobody can sign in.');
  if (!e.FIELD_ENCRYPTION_KEY) warnings.push('FIELD_ENCRYPTION_KEY is not set: bank details cannot be saved.');
  if (onVercel && !e.CRON_SECRET) warnings.push('CRON_SECRET is not set: scheduled jobs (accruals, reminders, expiries) do not run.');
  if (onVercel && e.TRUST_PROXY < 1) warnings.push('TRUST_PROXY is 0 on Vercel: every visitor shares the proxy address, so rate limits and audit IPs are wrong. Set TRUST_PROXY=1.');
  if (!onVercel && !e.ORIGIN_SECRET) warnings.push('ORIGIN_SECRET is not set: the API can be called directly, bypassing the front-end proxy.');
  if (!e.CLAMAV_HOST) warnings.push('CLAMAV_HOST is not set: uploads get the built-in content checks only, with no virus-signature scan.');
  if (new Set(e.JWT_ACCESS_SECRET).size < 16) warnings.push('JWT_ACCESS_SECRET looks low in randomness: use a random value of 48+ characters (openssl rand -base64 48).');
  if (!/^https:\/\//.test(e.APP_URL)) warnings.push(`APP_URL ${e.APP_URL} is not https: links in emails and secure cookies will not work as expected.`);
  return warnings;
}
