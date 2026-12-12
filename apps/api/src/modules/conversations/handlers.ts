import type { RequestHandler } from 'express';
import { authenticatedUser } from '../auth/middleware.js';
import type { ConversationService } from './service.js';

export function createConversationHandlers(service: ConversationService) {
  const create: RequestHandler = async (_req, res) => {
    const input = res.locals.conversationInput as { title: string };
    res.status(201).json({
      conversation: await service.create(
        authenticatedUser(res).id,
        input.title,
      ),
    });
  };
  const list: RequestHandler = async (_req, res) => {
    res.json({ conversations: await service.list(authenticatedUser(res).id) });
  };
  const messages: RequestHandler = async (req, res) => {
    res.json(
      await service.messages(
        authenticatedUser(res).id,
        String(req.params.id),
        res.locals.before as string | undefined,
      ),
    );
  };
  const remove: RequestHandler = async (req, res) => {
    await service.remove(authenticatedUser(res).id, String(req.params.id));
    res.status(200).json({ deleted: true });
  };
  return { create, list, messages, remove };
}
