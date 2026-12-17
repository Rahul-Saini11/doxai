import { isIP } from 'node:net';
import { z } from 'zod';
import { getDomain } from 'tldts';
const origin = z.url().refine((v) => {
  if (!URL.canParse(v)) return false;
  const url = new URL(v);
  return url.origin === v && ['http:', 'https:'].includes(url.protocol);
});
const secret = z
  .string()
  .refine(
    (value) =>
      /^[A-Za-z0-9+/]{43}=$/.test(value) &&
      Buffer.from(value, 'base64').length === 32,
  );
export const authSettings = z.object({
  AUTH_TRANSPORT: z
    .enum(['same-origin-proxy', 'direct'])
    .default('same-origin-proxy'),
  TRUST_PROXY_CIDRS: z
    .string()
    .default('')
    .refine(
      (value) =>
        !value ||
        value.split(',').every((entry) => {
          const parts = entry.trim().split('/');
          const family = isIP(parts[0] ?? '');
          return (
            family !== 0 &&
            parts.length <= 2 &&
            (parts.length === 1 ||
              (/^\d{1,3}$/.test(parts[1] ?? '') &&
                Number(parts[1]) <= (family === 4 ? 32 : 128)))
          );
        }),
    ),
  WEB_URL: origin.default('http://localhost:3000'),
  API_ORIGIN: origin.default('http://localhost:4000'),
  COGNITO_CLIENT_SECRET: z.string().min(1).max(256),
  AUTH_COOKIE_SECRET: secret,
  AUTH_CSRF_SECRET: secret,
  AUTH_LOGIN_MAX_AGE_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(28800)
    .default(28800),
  AUTH_REFRESH_MAX_AGE_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(86400)
    .default(86400),
  AUTH_PROVIDER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(10000)
    .default(10000),
  AUTH_MAX_LOGINS_PER_USER: z.coerce.number().int().min(1).max(20).default(10),
});
export function validCookieDeployment(
  config: z.infer<typeof authSettings> & {
    NODE_ENV: string;
    CORS_ALLOWED_ORIGINS: string[];
  },
) {
  if (
    ![config.WEB_URL, config.API_ORIGIN, ...config.CORS_ALLOWED_ORIGINS].every(
      (value) => URL.canParse(value),
    )
  )
    return false;
  const web = new URL(config.WEB_URL);
  const api = new URL(config.API_ORIGIN);
  const local =
    config.NODE_ENV !== 'production' &&
    web.hostname === 'localhost' &&
    api.hostname === 'localhost' &&
    web.protocol === api.protocol;
  if (
    config.AUTH_COOKIE_SECRET === config.AUTH_CSRF_SECRET ||
    !config.CORS_ALLOWED_ORIGINS.includes(config.WEB_URL)
  )
    return false;
  if (local)
    return config.CORS_ALLOWED_ORIGINS.every((value) => {
      const url = new URL(value);
      return url.hostname === 'localhost' && url.protocol === api.protocol;
    });
  if (config.AUTH_TRANSPORT === 'same-origin-proxy')
    return (
      web.protocol === 'https:' &&
      api.origin === web.origin &&
      config.CORS_ALLOWED_ORIGINS.length === 1 &&
      config.CORS_ALLOWED_ORIGINS[0] === web.origin
    );
  const domain = getDomain(api.hostname, { allowPrivateDomains: true });
  return (
    web.protocol === 'https:' &&
    api.protocol === 'https:' &&
    !!domain &&
    config.CORS_ALLOWED_ORIGINS.includes(config.WEB_URL) &&
    config.CORS_ALLOWED_ORIGINS.every((value) => {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        getDomain(url.hostname, { allowPrivateDomains: true }) === domain
      );
    }) &&
    getDomain(web.hostname, { allowPrivateDomains: true }) === domain
  );
}
