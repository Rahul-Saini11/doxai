import { Router } from 'express';
import type { ChatConfig } from '../../config/chat.js';
import type { ChatService } from '../chat/service.js';
import { createChatHandler } from '../chat/handlers.js';
import { validateTurn } from '../chat/validation.js';
import { requestCancellation } from '../../middleware/cancellation.js';
import type { ConversationService } from './service.js';
import { createConversationHandlers } from './handlers.js';
import {
  validateConversationBody,
  validateConversationId,
  validateMessageQuery,
} from './validation.js';
import { validateEmptyBody } from '../documents/validation.js';
export function createConversationRouter(
  conversations: ConversationService,
  chat: ChatService,
  config: ChatConfig,
) {
  const handlers = createConversationHandlers(conversations);
  return Router()
    .post('/', validateConversationBody, handlers.create)
    .get('/', handlers.list)
    .get(
      '/:id/messages',
      validateConversationId,
      validateMessageQuery,
      handlers.messages,
    )
    .post(
      '/:id/messages',
      validateConversationId,
      validateTurn(config),
      requestCancellation,
      createChatHandler(chat),
    )
    .delete('/:id', validateConversationId, validateEmptyBody, handlers.remove);
}
