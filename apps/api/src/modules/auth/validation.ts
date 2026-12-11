import { z } from 'zod';
import { AppError } from '../errors.js';

export function parseBearerToken(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(header ?? '');
  if (!match?.[1] || match[1].length > 8192)
    throw new AppError(401, 'UNAUTHORIZED');
  return match[1];
}
const profileSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.union([z.literal(true), z.literal('true')]),
  name: z.string().max(200).optional(),
});
export function parseVerifiedProfile(input: unknown) {
  return profileSchema.parse(input);
}
