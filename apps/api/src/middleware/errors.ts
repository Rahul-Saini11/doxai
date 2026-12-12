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
  if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'REQUEST_TOO_LARGE' } });
      return;
    }
    if (error.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'INVALID_JSON' } });
      return;
    }
  }
  const known = error instanceof AppError;
  res
    .status(known ? error.status : 500)
    .json({ error: { code: known ? error.code : 'INTERNAL_ERROR' } });
};
