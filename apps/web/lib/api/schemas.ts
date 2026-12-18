import { z } from 'zod';

export const versionSchema = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  status: z.enum(['PENDING', 'PROCESSING', 'READY', 'FAILED', 'SUPERSEDED']),
  fileSize: z.number(),
  pageCount: z.number().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
});
export const documentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  activeVersionId: z.uuid().nullable(),
  latestVersionId: z.uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  latestVersion: versionSchema.nullable(),
});
export const conversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const citationSchema = z.object({
  id: z.uuid(),
  citationIndex: z.number().int(),
  versionId: z.uuid(),
  documentName: z.string(),
  versionNumber: z.number().int(),
  pageNumber: z.number().int(),
  quote: z.string(),
  sourceAvailable: z.boolean(),
});
export const sourceSchema = citationSchema.extend({
  documentId: z.uuid(),
  messageId: z.uuid(),
});
export const messageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  role: z.enum(['USER', 'ASSISTANT']),
  content: z.string(),
  status: z.enum([
    'PENDING',
    'ANSWERED',
    'INSUFFICIENT_EVIDENCE',
    'OUTDATED',
    'FAILED',
  ]),
  requestId: z.uuid().nullable(),
  turnNumber: z.number().int(),
  position: z.number().int(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  citations: z.array(citationSchema),
});
export const messagesSchema = z.object({
  messages: z.array(messageSchema),
  nextCursor: z.uuid().nullable(),
});
export const grantSchema = z.object({
  url: z.url().refine((url) => new URL(url).protocol === 'https:'),
  expiresAt: z.string(),
});
export const uploadGrantSchema = z.object({
  uploadId: z.uuid(),
  url: z.url().refine((v) => new URL(v).protocol === 'https:'),
  fields: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});
export const acceptedUploadSchema = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  status: z.literal('ACCEPTED'),
});
export const sessionSchema = z.object({
  user: z.object({ name: z.string(), email: z.string() }),
  expires: z.string(),
  accessExpiresAt: z.string(),
});
export type Document = z.infer<typeof documentSchema>;
export type Version = z.infer<typeof versionSchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type Message = z.infer<typeof messageSchema>;
export type Citation = z.infer<typeof citationSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Session = z.infer<typeof sessionSchema>;
