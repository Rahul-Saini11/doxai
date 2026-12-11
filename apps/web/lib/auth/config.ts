import { z } from 'zod';

export function parseAuthEnv(env: Record<string, string | undefined>) {
  const origin = z
    .url()
    .refine(
      (v) =>
        URL.canParse(v) &&
        new URL(v).origin === v &&
        (new URL(v).protocol === 'https:' ||
          (new URL(v).protocol === 'http:' &&
            env.NODE_ENV !== 'production' &&
            ['localhost', '127.0.0.1'].includes(new URL(v).hostname))),
    );
  const result = z
    .object({
      AUTH_SECRET: z.string().min(32),
      AUTH_COGNITO_ID: z.string().min(1),
      AUTH_COGNITO_SECRET: z.string().min(1),
      AUTH_COGNITO_ISSUER: z
        .string()
        .regex(
          /^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com\/[a-z0-9-]+_[A-Za-z0-9]+$/,
        ),
      COGNITO_DOMAIN: z
        .url()
        .refine(
          (v) =>
            URL.canParse(v) &&
            new URL(v).protocol === 'https:' &&
            new URL(v).origin === v,
        ),
      WEB_URL: origin,
    })
    .safeParse(env);
  if (!result.success)
    throw new Error('Invalid web authentication configuration');
  return {
    ...result.data,
    secure: new URL(result.data.WEB_URL).protocol === 'https:',
  };
}
export type AuthEnvironment = ReturnType<typeof parseAuthEnv>;
export const SESSION_MAX_AGE = 8 * 60 * 60;
export const MAX_COOKIE_BYTES = 12000;
