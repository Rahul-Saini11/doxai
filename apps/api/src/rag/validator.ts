import { z } from 'zod';
import type { RetrievedChunk } from './retriever.js';

export interface SourceChunk extends RetrievedChunk {
  sourceId: string;
}
export const answerSchema = z
  .object({
    status: z.enum(['ANSWERED', 'INSUFFICIENT_EVIDENCE']),
    answer: z
      .string()
      .trim()
      .min(1)
      .max(8000)
      .refine((value) => !value.includes('\0')),
    citations: z
      .array(
        z
          .object({
            sourceId: z.string().regex(/^S[1-9]\d*$/),
            quote: z.string().trim().min(8).max(600),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();
export const ABSTENTION =
  "I couldn't find enough supporting evidence in your active documents to answer that question.";
export const insufficientEvidence = () => ({
  status: 'INSUFFICIENT_EVIDENCE' as const,
  answer: ABSTENTION,
  citations: [] as { sourceId: string; quote: string }[],
});
export type ValidatedAnswer = z.infer<typeof answerSchema>;
const normalize = (text: string) =>
  text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
export function inspectAnswer(
  input: unknown,
  sources: SourceChunk[],
): AnswerValidation {
  const reject = (code: string): AnswerValidation => ({ ok: false, code });
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success || Buffer.byteLength(parsed.data.answer) > 12000)
    return reject('INVALID_ANSWER_SHAPE_OR_SIZE');
  const answer = parsed.data;
  if (answer.status === 'INSUFFICIENT_EVIDENCE')
    return answer.citations.length === 0 &&
      !/\[[sS][^\]]*\]/.test(answer.answer)
      ? { ok: true, answer: insufficientEvidence() }
      : reject('ABSTENTION_HAS_CITATIONS');
  if (!answer.citations.length) return reject('MISSING_CITATIONS');
  const ids = new Set<string>();
  for (const citation of answer.citations) {
    const source = sources.find(
      (source) => source.sourceId === citation.sourceId,
    );
    const quote = normalize(citation.quote);
    if (!source) return reject('UNKNOWN_CITATION_SOURCE');
    if (ids.has(citation.sourceId)) return reject('DUPLICATE_CITATION_SOURCE');
    if (quote.length < 8 || quote.length > 600)
      return reject('INVALID_QUOTE_LENGTH');
    if (!normalize(source.content).includes(quote))
      return reject(`QUOTE_NOT_IN_SOURCE:${citation.sourceId}`);
    ids.add(citation.sourceId);
  }
  const markers = answer.answer.match(/\[[sS][^\]\r\n]*\]/g) ?? [];
  if ((answer.answer.match(/\[\s*[sS]/g) ?? []).length !== markers.length)
    return reject('MALFORMED_INLINE_MARKER');
  if (
    !markers.length ||
    markers.some(
      (marker) =>
        !/^\[S[1-9]\d*\]$/.test(marker) || !ids.has(marker.slice(1, -1)),
    )
  )
    return reject('MISSING_OR_UNKNOWN_INLINE_MARKER');
  if (
    ids.size !== new Set(markers.map((marker) => marker.slice(1, -1))).size ||
    /\[\s*\d+\s*\]/.test(answer.answer)
  )
    return reject('CITATION_MARKER_MISMATCH');
  // Accept PLAN's punctuation-before-marker form, but require a marker for every sentence/line.
  const attached = answer.answer.replace(
    /([.!?])\s*((?:\[S[1-9]\d*\]\s*)+)/g,
    ' $2$1 ',
  );
  const sentences = attached
    .split(/(?<=[.!?])\s+|\n+/u)
    .filter((part) => /[\p{L}\p{N}]/u.test(part.replace(/\[S\d+\]/g, '')));
  if (
    !sentences.length ||
    sentences.some((sentence) => !/\[S[1-9]\d*\]/.test(sentence))
  )
    return reject('UNCITED_SENTENCE');
  return {
    ok: true,
    answer: {
      ...answer,
      citations: answer.citations.map((citation) => ({
        ...citation,
        quote: normalize(citation.quote),
      })),
    },
  };
}

export type AnswerValidation =
  { ok: true; answer: ValidatedAnswer } | { ok: false; code: string };

export function validateAnswer(
  input: unknown,
  sources: SourceChunk[],
): ValidatedAnswer | null {
  const result = inspectAnswer(input, sources);
  return result.ok ? result.answer : null;
}
