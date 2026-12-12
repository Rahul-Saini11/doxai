import { z } from 'zod';

export const chatLimits = z.object({
  OPENAI_API_KEY: z.string().min(1).default('REPLACE_WITH_OPENAI_API_KEY'),
  OPENAI_EMBEDDING_MODEL: z
    .literal('text-embedding-3-small')
    .default('text-embedding-3-small'),
  OPENAI_CHAT_MODEL: z.string().min(1).max(100).default('gpt-4.1-mini'),
  RETRIEVAL_TOP_K: z.coerce.number().int().min(1).max(40).default(20),
  CONTEXT_TOP_K: z.coerce.number().int().min(1).max(8).default(8),
  SEMANTIC_MAX_DISTANCE: z.coerce.number().min(0).max(2).default(0.65),
  CHAT_MAX_QUESTION_BYTES: z.coerce
    .number()
    .int()
    .min(100)
    .max(4000)
    .default(4000),
  CHAT_MAX_QUERY_BYTES: z.coerce
    .number()
    .int()
    .min(1000)
    .max(8000)
    .default(6000),
  CHAT_MAX_CONTEXT_BYTES: z.coerce
    .number()
    .int()
    .min(2000)
    .max(24000)
    .default(16000),
  CHAT_MAX_HISTORY_BYTES: z.coerce
    .number()
    .int()
    .min(0)
    .max(8000)
    .default(6000),
  CHAT_MAX_INPUT_BYTES: z.coerce
    .number()
    .int()
    .min(6000)
    .max(40000)
    .default(30000),
  CHAT_MAX_OUTPUT_TOKENS: z.coerce
    .number()
    .int()
    .min(100)
    .max(2000)
    .default(1200),
  CHAT_HISTORY_TURNS: z.coerce.number().int().min(0).max(5).default(3),
  CHAT_TIMEOUT_MS: z.coerce.number().int().min(10000).max(45000).default(45000),
  AI_CALL_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(12000)
    .default(10000),
  CHAT_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(10),
  CHAT_TOKENS_PER_USER_DAY: z.coerce
    .number()
    .int()
    .min(100000)
    .max(10000000)
    .default(1000000),
  MAX_CONCURRENT_CHATS: z.coerce.number().int().min(1).max(8).default(4),
  MAX_CONCURRENT_CHATS_PER_USER: z.coerce
    .number()
    .int()
    .min(1)
    .max(4)
    .default(1),
  MAX_CONVERSATIONS_PER_USER: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(50),
  MAX_TURNS_PER_CONVERSATION: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(100),
});
export type ChatConfig = z.infer<typeof chatLimits>;
