import { z } from 'zod';
import type { RequestHandler } from 'express';
import type { ChatConfig } from '../../config/chat.js';
import { AppError } from '../errors.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const turnSchema = z
  .object({
    requestId: uuid,
    question: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .refine((value) => !value.includes('\0')),
    documentIds: z
      .array(uuid)
      .min(1)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
  })
  .strict();
export type TurnInput = z.infer<typeof turnSchema>;
export function validateTurn(config: ChatConfig): RequestHandler {
  return (req, res, next) => {
    const parsed = turnSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'INVALID_QUESTION');
    if (
      Buffer.byteLength(parsed.data.question) > config.CHAT_MAX_QUESTION_BYTES
    )
      throw new AppError(413, 'QUESTION_TOO_LARGE');
    res.locals.turnInput = parsed.data;
    next();
  };
}
