import { Router } from 'express';
import { getCurrentUser } from './handlers.js';

export function createAuthRouter() {
  return Router().get('/me', getCurrentUser);
}
