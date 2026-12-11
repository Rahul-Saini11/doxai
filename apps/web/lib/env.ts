import { z } from 'zod';

export function parseWebEnv(env: Record<string, string | undefined>) {
  const result = z
    .object({
      NODE_ENV: z
        .enum(['development', 'test', 'production'])
        .default('development'),
      API_URL: z
        .url()
        .refine(
          (value) =>
            URL.canParse(value) &&
            ['http:', 'https:'].includes(new URL(value).protocol),
        ),
    })
    .refine(({ NODE_ENV, API_URL }) => {
      if (NODE_ENV !== 'production') return true;
      if (!URL.canParse(API_URL)) return false;
      const url = new URL(API_URL);
      return (
        url.protocol === 'https:' ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      );
    })
    .safeParse(env);
  if (!result.success)
    throw new Error('Invalid web environment: API_URL or NODE_ENV');
  return result.data;
}
