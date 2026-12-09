import { z } from 'zod';

/** Typed, validated environment. Every default is safe for local development. */
const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Which process this is. `all` runs api + realtime + workers in one (local dev). */
  RB_ROLE: z.enum(['all', 'api', 'realtime', 'worker']).default('all'),
  PORT: z.coerce.number().default(4000),
  REALTIME_PORT: z.coerce.number().default(4001),
  PUBLIC_URL: z.string().default('http://localhost:4000'),

  DATABASE_URL: z.string().default('postgres://remotebites:remotebites@localhost:5432/remotebites'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(16).default('dev-only-secret-change-me-please'),
  ACCESS_TTL_SECONDS: z.coerce.number().default(15 * 60),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  MAIL_FROM: z.string().default('Remote Bites <hello@remotebites.dev>'),
  /** Return the sign-in code in the API response. Never enable in production. */
  DEV_EXPOSE_OTP: z.stringbool().default(true),

  GOOGLE_CLIENT_IDS: z.string().default(''),

  /** Cart holds: base lifetime, renewal window and absolute cap. */
  HOLD_SECONDS: z.coerce.number().default(8 * 60),
  HOLD_CAP_SECONDS: z.coerce.number().default(20 * 60),
  PAYMENT_WINDOW_SECONDS: z.coerce.number().default(5 * 60),
  /** How long a READY order is kept before it counts as not collected. */
  KEEP_WARM_SECONDS: z.coerce.number().default(15 * 60),

  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  /** Secret the mock gateway signs its webhooks with. */
  MOCK_WEBHOOK_SECRET: z.string().default('mock-webhook-secret'),

  UPLOAD_DIR: z.string().default('.uploads'),

  /** Where dish photos live. `local` serves them from UPLOAD_DIR at /media. */
  MEDIA_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Public base for media URLs, e.g. a CDN in front of the bucket. Empty = relative /media paths. */
  MEDIA_PUBLIC_URL: z.string().default(''),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: z.string().default('remote-bites-media'),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  S3_FORCE_PATH_STYLE: z.stringbool().default(true),

  /** Background removal for dish photos. `off` keeps photos as uploaded. */
  CUTOUT_MODEL: z.enum(['isnet', 'silueta', 'off']).default('isnet'),
  /** Models are fetched once into this cache on first use, never committed. */
  MODEL_DIR: z.string().default('.cache/models'),
  MODEL_BASE_URL: z.string().default('https://github.com/danielgatis/rembg/releases/download/v0.0.0'),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.DEV_EXPOSE_OTP) {
    throw new Error('DEV_EXPOSE_OTP must be false in production');
  }
  return parsed.data;
}

export const CONFIG = Symbol('CONFIG');
