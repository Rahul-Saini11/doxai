import type { PrismaClient } from '../../infrastructure/database/index.js';
import type { ChatConfig } from '../../config/chat.js';
import { AppError } from '../errors.js';
import {
  assertConversation,
  visibleConversation,
  messageViews,
} from './access.js';
import { lockUser, lockConversation } from './lifecycle.js';

export function createConversationService(
  db: PrismaClient,
  config: ChatConfig,
) {
  return {
    async create(userId: string, title: string) {
      return db.$transaction(async (tx) => {
        await lockUser(tx, userId);
        if (
          (await tx.conversation.count({ where: { userId } })) >=
          config.MAX_CONVERSATIONS_PER_USER
        )
          throw new AppError(429, 'CONVERSATION_LIMIT');
        return tx.conversation.create({
          data: { userId, title },
          select: { id: true, title: true, createdAt: true, updatedAt: true },
        });
      });
    },
    list: (userId: string) =>
      db.conversation.findMany({
        where: visibleConversation(userId),
        select: { id: true, title: true, createdAt: true, updatedAt: true },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: config.MAX_CONVERSATIONS_PER_USER,
      }),
    async messages(userId: string, id: string, before?: string) {
      await assertConversation(db, userId, id);
      let boundary: { turnNumber: number; position: number } | undefined;
      if (before) {
        const cursor = await db.message.findFirst({
          where: { id: before, conversationId: id },
          select: { turnNumber: true, position: true },
        });
        if (!cursor) throw new AppError(404, 'NOT_FOUND');
        boundary = cursor;
      }
      const rows = await db.message.findMany({
        where: {
          conversationId: id,
          ...(boundary
            ? {
                OR: [
                  { turnNumber: { lt: boundary.turnNumber } },
                  {
                    turnNumber: boundary.turnNumber,
                    position: { lt: boundary.position },
                  },
                ],
              }
            : {}),
        },
        select: { id: true },
        orderBy: [{ turnNumber: 'desc' }, { position: 'desc' }],
        take: 11,
      });
      const views = await messageViews(
        db,
        userId,
        rows.map((row) => row.id),
      );
      const ordered = rows
        .map((row) => views.find((message) => message.id === row.id))
        .filter((message) => message !== undefined);
      const page: typeof ordered = [];
      for (const message of ordered.slice(0, 10)) {
        if (Buffer.byteLength(JSON.stringify([...page, message])) > 96000)
          break;
        page.push(message);
      }
      await assertConversation(db, userId, id);
      return {
        messages: page.reverse(),
        nextCursor: ordered.length > page.length ? (page[0]?.id ?? null) : null,
      };
    },
    async remove(userId: string, id: string) {
      await db.$transaction(async (tx) => {
        await lockUser(tx, userId);
        await lockConversation(tx, id, userId);
        await tx.conversation.delete({ where: { id } });
      });
    },
  };
}
export type ConversationService = ReturnType<typeof createConversationService>;
