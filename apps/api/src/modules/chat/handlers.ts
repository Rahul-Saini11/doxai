import type { RequestHandler } from 'express';
import { authenticatedUser } from '../auth/middleware.js';
import type { ChatService } from './service.js';
import type { TurnInput } from './validation.js';
export function createChatHandler(service: ChatService): RequestHandler {
  return async (req, res) => {
    res.json(
      await service.answer(
        authenticatedUser(res).id,
        String(req.params.id),
        res.locals.turnInput as TurnInput,
        res.locals.requestSignal as AbortSignal,
      ),
    );
  };
}
