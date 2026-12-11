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
    .safeParse(env);
  if (!result.success)
    throw new Error('Invalid web environment: API_URL or NODE_ENV');
  return result.data;
}
