import { z } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';

export const conversationBody = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(150)
      .refine((value) => !value.includes('\0'))
      .default('New conversation'),
  })
  .strict();
export const validateConversationBody: RequestHandler = (req, res, next) => {
  const parsed = conversationBody.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'INVALID_CONVERSATION');
  res.locals.conversationInput = parsed.data;
  next();
};
export const validateConversationId: RequestHandler = (req, _res, next) => {
  if (!z.uuid().safeParse(req.params.id).success)
    throw new AppError(404, 'NOT_FOUND');
  next();
};
export const validateMessageQuery: RequestHandler = (req, res, next) => {
  const parsed = z
    .object({ before: z.uuid().optional() })
    .strict()
    .safeParse(req.query);
  if (!parsed.success) throw new AppError(400, 'INVALID_PAGINATION');
  res.locals.before = parsed.data.before;
  next();
};
