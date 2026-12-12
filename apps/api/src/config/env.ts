import { z } from 'zod';
import { authSettings, validCookieDeployment } from './auth.js';
import { ingestionLimits } from './ingestion.js';
import { chatLimits } from './chat.js';

const origin = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
}, 'Must be an exact HTTP(S) origin without a path');

const schema = ingestionLimits.extend({
  ...chatLimits.shape,
  ...authSettings.shape,
  COGNITO_USER_POOL_ID: z.string().regex(/^[a-z]{2}-[a-z]+-\d_[A-Za-z0-9]+$/),
  COGNITO_CLIENT_ID: z.string().min(1).max(128),
  AWS_REGION: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  AWS_S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  DOWNLOAD_GRANT_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(300)
    .default(30),
  MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(25000000)
    .default(25000000),
  MAX_DOCUMENTS_PER_USER: z.coerce.number().int().min(1).max(50).default(50),
  UPLOAD_GRANT_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(300)
    .default(300),
  DOWNLOAD_GRANT_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(60)
    .default(60),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .url()
    .refine(
      (value) =>
        URL.canParse(value) &&
        ['postgres:', 'postgresql:'].includes(new URL(value).protocol),
    ),
  REDIS_URL: z
    .url()
    .refine(
      (value) =>
        URL.canParse(value) &&
        ['redis:', 'rediss:'].includes(new URL(value).protocol),
    ),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .transform((value) => value.split(',').map((entry) => entry.trim()))
    .pipe(z.array(origin).min(1)),
  LOG_LEVEL: z
    .enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  DEPENDENCY_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(10000)
    .default(2000),
  SHUTDOWN_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(30000)
    .default(10000),
});

export type ApiConfig = z.infer<typeof schema>;

export function parseApiEnv(
  env: Record<string, string | undefined>,
): ApiConfig {
  const result = schema
    .refine(validCookieDeployment, {
      path: ['WEB_URL'],
      message: 'Invalid cookie deployment or keys',
    })
    .refine(
      (c) =>
        c.CHAT_MAX_QUERY_BYTES >= c.CHAT_MAX_QUESTION_BYTES &&
        c.CHAT_MAX_INPUT_BYTES >= c.CHAT_MAX_QUESTION_BYTES + 2048 &&
        c.CHAT_TOKENS_PER_USER_DAY >=
          2 * (c.CHAT_MAX_INPUT_BYTES + c.CHAT_MAX_OUTPUT_TOKENS + 4096) +
            c.CHAT_MAX_QUERY_BYTES +
            1024,
      { path: ['CHAT_MAX_INPUT_BYTES'], message: 'Inconsistent chat limits' },
    )
    .safeParse(env);
  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path[0])),
    ].join(', ');
    // Never render input values or Zod issue details: URLs may contain passwords.
    throw new Error(`Invalid API environment fields: ${fields}`);
  }
  return result.data;
}
