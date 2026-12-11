import type { RequestHandler, ErrorRequestHandler } from 'express';
import { AppError } from '../modules/errors.js';

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND' } });
};
export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  _next,
) => {
  const known = error instanceof AppError;
  res
    .status(known ? error.status : 500)
    .json({ error: { code: known ? error.code : 'INTERNAL_ERROR' } });
};
