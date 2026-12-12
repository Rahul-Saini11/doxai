import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chunkingLimits, type WorkerConfig } from '../config/ingestion.js';
import { IngestionError, preparedPdfSchema } from './types.js';

export async function parsePdf(
  bytes: Buffer,
  config: WorkerConfig,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const compiled = new URL('./pdf-process.js', import.meta.url);
  const source = existsSync(compiled)
    ? compiled
    : new URL('./pdf-process.ts', import.meta.url);
  return new Promise<ReturnType<typeof preparedPdfSchema.parse>>(
    (resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          `--max-old-space-size=${config.PDF_PARSE_MEMORY_MB}`,
          ...(source.pathname.endsWith('.ts') ? ['--import', 'tsx'] : []),
          fileURLToPath(source),
          String(config.MAX_PDF_PAGES),
          String(config.MAX_EXTRACTED_CHARACTERS),
          JSON.stringify(chunkingLimits.parse(config)),
        ],
        {
          stdio: ['pipe', 'pipe', 'ignore'],
          env: {
            PATH: process.env.PATH ?? '',
            ...(process.env.SystemRoot
              ? { SystemRoot: process.env.SystemRoot }
              : {}),
          },
        },
      );
      let size = 0;
      const output: Buffer[] = [];
      let settled = false;
      const fail = (code: string) => {
        if (settled) return;
        settled = true;
        child.kill('SIGKILL');
        reject(
          new IngestionError(
            code,
            code !== 'INGESTION_CANCELLED' && code !== 'PARSER_UNAVAILABLE',
          ),
        );
      };
      const abort = () => fail('INGESTION_CANCELLED');
      const timeout = setTimeout(
        () => fail('PDF_PARSE_TIMEOUT'),
        config.PDF_PARSE_TIMEOUT_MS,
      );
      signal.addEventListener('abort', abort, { once: true });
      child.stdout.on('data', (data: Buffer) => {
        size += data.length;
        if (size > config.MAX_EXTRACTED_CHARACTERS * 6 + 1000000)
          fail('PDF_TEXT_LIMIT');
        else output.push(data);
      });
      child.on('error', () => fail('PARSER_UNAVAILABLE'));
      child.stdin.on('error', () => {});
      child.once('close', (code) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
        if (settled) return;
        settled = true;
        try {
          const decoded: unknown = JSON.parse(
            Buffer.concat(output).toString('utf8'),
          );
          if (code !== 0) {
            const known =
              typeof decoded === 'object' &&
              decoded !== null &&
              'error' in decoded &&
              typeof decoded.error === 'string' &&
              [
                'PDF_PAGE_LIMIT',
                'PDF_TEXT_LIMIT',
                'SCANNED_OR_EMPTY_PDF',
                'UNSUPPORTED_PDF_LAYOUT',
                'INVALID_OR_ENCRYPTED_PDF',
                'UNSUPPORTED_PDF_TEXT',
                'DOCUMENT_TOKEN_LIMIT',
                'CHUNK_TOKEN_LIMIT',
                'CHUNK_LIMIT',
                'INVALID_CHUNK_CONFIGURATION',
              ].includes(decoded.error)
                ? decoded.error
                : 'PDF_RESOURCE_LIMIT';
            reject(new IngestionError(known));
            return;
          }
          const parsed = preparedPdfSchema.parse(decoded);
          if (
            parsed.pageCount > config.MAX_PDF_PAGES ||
            parsed.chunks.length > config.MAX_CHUNKS_PER_DOCUMENT ||
            parsed.chunks.some(
              (chunk, index) =>
                chunk.chunkIndex !== index ||
                chunk.pageNumber > parsed.pageCount ||
                chunk.tokenCount > config.CHUNK_SIZE,
            )
          )
            throw new Error();
          resolve(parsed);
        } catch {
          reject(new IngestionError('INVALID_PARSER_OUTPUT'));
        }
      });
      child.stdin.end(bytes);
    },
  );
}
