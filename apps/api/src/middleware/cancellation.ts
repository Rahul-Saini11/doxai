import type { RequestHandler } from 'express';
export const requestCancellation: RequestHandler = (_req, res, next) => {
  const controller = new AbortController();
  const close = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.once('close', close);
  res.once('finish', () => res.removeListener('close', close));
  res.locals.requestSignal = controller.signal;
  next();
};
