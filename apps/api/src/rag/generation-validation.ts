import { z } from 'zod';
import {
  inspectAnswer,
  insufficientEvidence,
  type AnswerValidation,
  type SourceChunk,
} from './validator.js';

const sourceId = z.string().regex(/^S[1-9]\d*$/);
export const generatedAnswerSchema = z
  .object({
    status: z.enum(['ANSWERED', 'INSUFFICIENT_EVIDENCE']),
    segments: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(8000),
            sourceIds: z.array(sourceId).min(1).max(8),
          })
          .strict(),
      )
      .max(40),
    citations: z
      .array(
        z
          .object({
            sourceId,
            quote: z.string().trim().min(8).max(600),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();

// One set of segment sources applies to every sentence in that segment.
// Build the markers ourselves; the model must never supply display markers.
export function validateGeneratedAnswer(
  input: unknown,
  sources: SourceChunk[],
): AnswerValidation {
  const parsed = generatedAnswerSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      code: `INVALID_GENERATION_SHAPE:${issue?.path.join('.') ?? 'root'}:${issue?.code ?? 'invalid'}`,
    };
  }
  const generated = parsed.data;
  if (generated.status === 'INSUFFICIENT_EVIDENCE') {
    return generated.segments.length || generated.citations.length
      ? { ok: false, code: 'ABSTENTION_MUST_HAVE_EMPTY_SEGMENTS_AND_CITATIONS' }
      : { ok: true, answer: insufficientEvidence() };
  }
  if (!generated.segments.length)
    return { ok: false, code: 'ANSWER_REQUIRES_SEGMENTS' };
  const citationIds = new Set(generated.citations.map((c) => c.sourceId));
  const available = new Set(sources.map((s) => s.sourceId));
  const rendered: string[] = [];
  for (const [index, segment] of generated.segments.entries()) {
    if (segment.text.includes('\0') || /\[\s*(?:[sS]|\d)/u.test(segment.text))
      return {
        ok: false,
        code: `SEGMENT_${index}_CONTAINS_FORBIDDEN_MARKER_OR_NULL`,
      };
    if (new Set(segment.sourceIds).size !== segment.sourceIds.length)
      return { ok: false, code: `SEGMENT_${index}_DUPLICATE_SOURCE` };
    if (
      segment.sourceIds.some((id) => !available.has(id) || !citationIds.has(id))
    )
      return {
        ok: false,
        code: `SEGMENT_${index}_SOURCE_MISSING_FROM_CONTEXT_OR_CITATIONS`,
      };
    const sentences = segment.text
      .split(/(?<=[.!?])\s+|\n+/u)
      .filter((text) => text.trim());
    if (
      !sentences.length ||
      sentences.some((text) => !/[\p{L}\p{N}]/u.test(text))
    )
      return { ok: false, code: `SEGMENT_${index}_REQUIRES_TEXT` };
    const markers = segment.sourceIds.map((id) => `[${id}]`).join(' ');
    rendered.push(sentences.map((text) => `${text} ${markers}`).join(' '));
  }
  return inspectAnswer(
    {
      status: 'ANSWERED',
      answer: rendered.join('\n'),
      citations: generated.citations,
    },
    sources,
  );
}

export function generationFeedback(code: string) {
  return `Validation failure: ${code}. Return a complete corrected structured response. Every ANSWERED segment needs plain text and sourceIds present in SOURCE_DATA and citations; never put citation markers in text. Every citation quote must be one contiguous verbatim substring of that source (8–600 characters). Use each citation in a segment and do not duplicate citation entries. For insufficient evidence use empty segments and citations. Do not change supported facts merely to pass validation.`;
}
