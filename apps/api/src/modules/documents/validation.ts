import { z } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';

export const validateDocumentId: RequestHandler = (req, _res, next) => {
  if (!z.uuid().safeParse(req.params.id).success)
    throw new AppError(404, 'NOT_FOUND');
  next();
};
const uploadSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    size: z.number().int().positive(),
    contentType: z.literal('application/pdf'),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    idempotencyKey: z.uuid(),
    documentId: z.uuid().optional(),
  })
  .strict();
export type UploadInput = z.infer<typeof uploadSchema>;
export function validateUploadInput(
  input: unknown,
  maxSize: number,
): UploadInput {
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, 'INVALID_UPLOAD');
  if (parsed.data.size > maxSize) throw new AppError(413, 'FILE_TOO_LARGE');
  return parsed.data;
}

export const validateUploadId: RequestHandler = (req, _res, next) => {
  if (!z.uuid().safeParse(req.params.uploadId).success)
    throw new AppError(404, 'NOT_FOUND');
  next();
};
export function validateUploadBody(
  maxSize: number,
  replacement = false,
): RequestHandler {
  return (req, res, next) => {
    const parsed = uploadSchema.omit({ documentId: true }).safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'INVALID_UPLOAD');
    res.locals.uploadInput = validateUploadInput(
      {
        ...parsed.data,
        ...(replacement ? { documentId: String(req.params.id) } : {}),
      },
      maxSize,
    );
    next();
  };
}
export const validateEmptyBody: RequestHandler = (req, _res, next) => {
  if (
    !z
      .object({})
      .strict()
      .safeParse(req.body ?? {}).success
  )
    throw new AppError(400, 'INVALID_REQUEST');
  next();
};
export const requireJson: RequestHandler = (req, _res, next) => {
  if (req.method === 'POST' && !req.is('application/json'))
    throw new AppError(415, 'JSON_REQUIRED');
  next();
};
