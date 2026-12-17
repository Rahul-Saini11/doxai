import { z } from 'zod';
export function parseWebEnv(env: Record<string, string | undefined>) {
  const result = z
    .object({
      API_UPSTREAM_ORIGIN: z
        .url()
        .default('http://localhost:4000')
        .refine((value) => {
          if (!URL.canParse(value)) return false;
          const url = new URL(value);
          return (
            url.origin === value &&
            !url.username &&
            !url.password &&
            (url.protocol === 'https:' ||
              (env.NODE_ENV !== 'production' &&
                url.protocol === 'http:' &&
                ['localhost', 'api'].includes(url.hostname)))
          );
        }),
    })
    .safeParse(env);
  if (!result.success)
    throw new Error(
      'Invalid API_UPSTREAM_ORIGIN: use an exact HTTPS backend origin in production',
    );
  return result.data;
}
