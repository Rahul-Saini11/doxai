import { z } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';
const email = z.email().max(254).trim().toLowerCase();
const password = z
  .string()
  .min(1)
  .max(256)
  .refine((v) => !v.includes('\0'));
const code = z.string().regex(/^[0-9]{6,8}$/);
export const authSchemas = {
  register: z
    .object({
      email,
      password: password.min(8),
      name: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .refine((v) => !v.includes('\0')),
    })
    .strict(),
  login: z.object({ email, password }).strict(),
  verify: z.object({ email, code }).strict(),
  email: z.object({ email }).strict(),
  reset: z.object({ email, code, password: password.min(8) }).strict(),
  empty: z.object({}).strict(),
};
export type Credentials = z.infer<typeof authSchemas.login>;
export function validateAuthBody(schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'INVALID_AUTH_REQUEST');
    res.locals.authInput = parsed.data;
    next();
  };
}
export const envelopeSchema = z.object({
  grantId: z.uuid(),
  sub: z.string().min(1).max(128),
  expiresAt: z.number().int().positive(),
});
export const tokenEnvelopeSchema = envelopeSchema.extend({
  token: z.string().min(1).max(8192),
  tokenExpiresAt: z.number().int().positive().optional(),
});
export type LoginContext = z.infer<typeof envelopeSchema>;
export type TokenEnvelope = z.infer<typeof tokenEnvelopeSchema>;
