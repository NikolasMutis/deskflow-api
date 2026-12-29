import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  CORS_ORIGIN: z.string().default('*'),
  STORAGE_DRIVER: z.enum(['postgres', 'memory']).default('postgres'),
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long')
    .default('dev-only-insecure-secret-change-me-32-chars'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  corsOrigin: string;
  storageDriver: 'postgres' | 'memory';
  databaseUrl?: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  rateLimitWindowMs: number;
  rateLimitMax: number;
}

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = parsed.data;

  if (data.STORAGE_DRIVER === 'postgres' && !data.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when STORAGE_DRIVER=postgres');
  }

  if (
    data.NODE_ENV === 'production' &&
    data.JWT_SECRET === 'dev-only-insecure-secret-change-me-32-chars'
  ) {
    throw new Error('JWT_SECRET must be explicitly configured in production');
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    corsOrigin: data.CORS_ORIGIN,
    storageDriver: data.STORAGE_DRIVER,
    databaseUrl: data.DATABASE_URL,
    jwtSecret: data.JWT_SECRET,
    jwtExpiresIn: data.JWT_EXPIRES_IN,
    rateLimitWindowMs: data.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: data.RATE_LIMIT_MAX,
  };
}
