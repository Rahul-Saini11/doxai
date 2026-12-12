import { z } from 'zod';
export function parseWebEnv(env: Record<string, string | undefined>) {
  const result = z
    .object({
      NEXT_PUBLIC_API_URL: z
        .url()
        .default('http://localhost:4000')
        .refine((value) => {
          const url = new URL(value);
          return (
            url.origin === value &&
            (url.protocol === 'https:' ||
              (url.protocol === 'http:' && url.hostname === 'localhost'))
          );
        }),
    })
    .safeParse(env);
  if (!result.success) throw new Error('Invalid public API origin');
  return result.data;
}
