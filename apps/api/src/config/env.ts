import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  INSTANCE_ID: z.string().min(1).default('api-1'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),

  DATABASE_URL: z.string().default('postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(16).default('dev-only-change-this-secret-at-least-32-chars'),
  JWT_EXPIRES_IN: z.string().default('24h'),

  ADMIN_EMAIL: z.string().email().default('admin@krikbuzz.live'),
  ADMIN_PASSWORD: z.string().min(8).default('ChangeMeAdmin!2025'),
  ADMIN_NAME: z.string().min(2).default('Krikbuzz Admin'),

  SIMULATOR_ENABLED: z
    .string()
    .transform((v) => v !== 'false' && v !== '0')
    .default('true'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(10000).default(2500),
  SIMULATOR_LOCK_TTL_MS: z.coerce.number().int().min(2000).max(60000).default(10000),
  SIMULATOR_LOCK_RENEW_MS: z.coerce.number().int().min(500).max(20000).default(3000),
  DEMO_MATCH_ID: z.string().min(1).default('demo'),

  WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  WS_MAX_BUFFERED_AMOUNT: z.coerce.number().int().min(4096).max(10485760).default(262144),

  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(10000),
  ASK_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  ASK_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),

  LLM_PROVIDER: z.enum(['gemini', 'groq', 'none']).default('none'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default('gemini-2.0-flash'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(4000),
  LLM_MODERATION_TIMEOUT_MS: z.coerce.number().int().min(300).max(8000).default(2000),
  LLM_BREAKER_THRESHOLD: z.coerce.number().int().min(1).max(20).default(3),
  LLM_BREAKER_COOLDOWN_MS: z.coerce.number().int().min(1000).max(300000).default(30000),

  VAPID_PUBLIC_KEY: z.string().default(''),
  VAPID_PRIVATE_KEY: z.string().default(''),
  VAPID_SUBJECT: z.string().default('mailto:admin@krikbuzz.live'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(overrides?: Partial<Record<string, string>>): AppConfig {
  return envSchema.parse({ ...process.env, ...overrides });
}
