import { z } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';
export const validateCitationId: RequestHandler = (req, _res, next) => {
  if (!z.uuid().safeParse(req.params.id).success)
    throw new AppError(404, 'NOT_FOUND');
  next();
};
