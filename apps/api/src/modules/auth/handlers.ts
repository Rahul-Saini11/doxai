import type { RequestHandler } from 'express';
import { authenticatedUser } from './middleware.js';

export const getCurrentUser: RequestHandler = (_req, res) => {
  const user = authenticatedUser(res);
  res.json({ user: { id: user.id, name: user.name, email: user.email } });
};
