import { getEncoding } from 'js-tiktoken';
import {
  CHUNK_BOUNDARY_RESERVE,
  type ChunkConfig,
} from '../config/ingestion.js';
import { IngestionError, type ParsedPdf, type Chunk } from './types.js';
const encoder = getEncoding('cl100k_base');
export function chunkPdf(pdf: ParsedPdf, config: ChunkConfig): Chunk[] {
  const chunks: Chunk[] = [];
  let documentTokens = 0;
  const encode = (text: string) => encoder.encode(text, [], []);
  // Token boundaries can bisect a UTF-8 character. Expand the start and shrink the end
  // to preserve original characters instead of introducing replacement glyphs.
  const window = (tokens: number[], start: number, end: number) => {
    let text = encoder.decode(tokens.slice(start, end));
    while (start > 0 && text.startsWith('\uFFFD')) {
      start--;
      text = encoder.decode(tokens.slice(start, end));
    }
    while (end > start && text.endsWith('\uFFFD')) {
      end--;
      text = encoder.decode(tokens.slice(start, end));
    }
    return { text, start, end };
  };
  for (const page of new Set(pdf.blocks.map((b) => b.pageNumber))) {
    let current = '';
    let kind: Chunk['metadata']['kind'] = 'paragraph';
    const emit = (text: string) => {
      const count = encode(text).length;
      if (!text.trim()) return;
      if (count > config.CHUNK_SIZE)
        throw new IngestionError('CHUNK_TOKEN_LIMIT');
      chunks.push({
        chunkIndex: chunks.length,
        pageNumber: page,
        content: text,
        tokenCount: count,
        metadata: { kind },
      });
      if (chunks.length > config.MAX_CHUNKS_PER_DOCUMENT)
        throw new IngestionError('CHUNK_LIMIT');
    };
    const blocks = pdf.blocks
      .filter((b) => b.pageNumber === page)
      .flatMap((block) =>
        block.kind === 'table'
          ? block.text
              .split('\n')
              .filter((text) => text.trim())
              .map((text) => ({ ...block, text }))
          : [block],
      );
    for (const block of blocks) {
      if (block.text.includes('\0') || block.text.includes('\uFFFD'))
        throw new IngestionError('UNSUPPORTED_PDF_TEXT');
      const tokens = encode(block.text);
      documentTokens += tokens.length;
      if (documentTokens > config.MAX_DOCUMENT_TOKENS)
        throw new IngestionError('DOCUMENT_TOKEN_LIMIT');
      const candidate = current ? current + '\n\n' + block.text : block.text;
      if (encode(candidate).length <= config.CHUNK_SIZE) {
        current = candidate;
        if (block.kind === 'table') kind = 'table';
        continue;
      }
      if (current) {
        emit(current);
        const previous = encode(current);
        current = config.CHUNK_OVERLAP
          ? window(
              previous,
              Math.max(0, previous.length - config.CHUNK_OVERLAP),
              previous.length,
            ).text
          : '';
      }
      kind = block.kind;
      if (
        encode((current ? current + '\n\n' : '') + block.text).length <=
        config.CHUNK_SIZE
      ) {
        current = (current ? current + '\n\n' : '') + block.text;
        continue;
      }
      current = '';
      for (let start = 0; start < tokens.length;) {
        const piece = window(
          tokens,
          start,
          Math.min(
            start + config.CHUNK_SIZE - CHUNK_BOUNDARY_RESERVE,
            tokens.length,
          ),
        );
        const { text, end } = piece;
        if (end === tokens.length) {
          current = text;
          break;
        }
        emit(text);
        start = Math.max(start + 1, end - config.CHUNK_OVERLAP);
      }
    }
    if (current) emit(current);
  }
  if (!chunks.length) throw new IngestionError('SCANNED_OR_EMPTY_PDF');
  return chunks;
}
