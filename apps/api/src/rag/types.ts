import { z } from 'zod';
export class IngestionError extends Error {
  constructor(
    public readonly code: string,
    public readonly permanent = true,
  ) {
    super(code);
  }
}
export const parsedPdfSchema = z.object({
  pageCount: z.number().int().min(1).max(300),
  blocks: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(300),
        text: z.string().min(1),
        kind: z.enum(['paragraph', 'table']),
      }),
    )
    .min(1),
});
export type ParsedPdf = z.infer<typeof parsedPdfSchema>;
export const chunkSchema = z.object({
  chunkIndex: z.number().int().min(0),
  pageNumber: z.number().int().min(1).max(300),
  content: z.string().min(1),
  tokenCount: z.number().int().min(1).max(1000),
  metadata: z.object({ kind: z.enum(['paragraph', 'table']) }),
});
export type Chunk = z.infer<typeof chunkSchema>;
export const preparedPdfSchema = z.object({
  pageCount: z.number().int().min(1).max(300),
  chunks: z.array(chunkSchema).min(1).max(2000),
});
