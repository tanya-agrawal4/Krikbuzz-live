import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const optionalNonEmpty = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const postgresUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
    'DATABASE_URL must start with postgresql:// or postgres://',
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGIN: z.preprocess(
      (value) => (typeof value === 'string' ? value.trim() : value),
      z.string().optional().default(''),
    ),
    RENDER_EXTERNAL_URL: optionalNonEmpty,
    LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
    DATABASE_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      postgresUrlSchema.optional(),
    ),
    JWT_SECRET: optionalNonEmpty.refine(
      (value) => value === undefined || value.length >= 32,
      'JWT_SECRET must be at least 32 characters when provided',
    ),
    JWT_EXPIRES_IN: z.string().trim().min(1).default('1d'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .default(15 * 60 * 1000),
    AUTH_SIGNUP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
    AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
    SIMULATOR_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(3000),
    WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
    WS_MAX_BUFFERED_BYTES: z.coerce
      .number()
      .int()
      .min(64 * 1024)
      .default(1024 * 1024),
    AI_PROVIDER: z.enum(['gemini', 'groq']).default('gemini'),
    GEMINI_API_KEY: optionalNonEmpty,
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
    GROQ_API_KEY: optionalNonEmpty,
    GROQ_MODEL: z.string().trim().min(1).default('llama-3.1-8b-instant'),
    AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
    AI_COMMENTARY_MAX_QUEUE: z.coerce.number().int().min(10).max(500).default(100),
    ASK_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
    ASK_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
    CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(10_000),
    CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'test' && !data.DATABASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required outside the test environment',
      });
    }
    if (data.NODE_ENV !== 'test' && !data.JWT_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET is required outside the test environment',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}

export function loadDotEnv(): void {
  // Prefer backend/.env, then fall back to the repository root .env without overwriting existing vars.
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
}

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    loadDotEnv();
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function parseCorsOrigins(rawOrigins: string): string[] {
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
