import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { IngestionError, type ParsedPdf } from './types.js';
import { chunkPdf } from './chunker.js';
import { chunkingLimits } from '../config/ingestion.js';

// Child process: no AWS/OpenAI/database credentials, no disk output and no PDF scripting/rendering.
console.log = console.warn = console.error = () => {};
const maxPages = Number(process.argv[2]);
const maxCharacters = Number(process.argv[3]);
let inputSize = 0;
const input: Buffer[] = [];
for await (const bytes of process.stdin) {
  inputSize += bytes.length;
  if (inputSize > 25000000) process.exit(1);
  input.push(Buffer.from(bytes));
}
try {
  const chunkConfig = chunkingLimits.parse(JSON.parse(process.argv[4] ?? '{}'));
  const task = getDocument({
    data: new Uint8Array(Buffer.concat(input)),
    verbosity: 0,
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    maxImageSize: 0,
    enableXfa: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
  });
  const pdf = await task.promise;
  if (pdf.numPages > maxPages) throw new Error('PDF_PAGE_LIMIT');
  const blocks: ParsedPdf['blocks'] = [];
  let characters = 0;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const items = content.items.filter(
      (item): item is TextItem => 'str' in item && item.str.trim().length > 0,
    );
    if (
      items.some(
        (i) =>
          Math.abs(i.transform[1] ?? 0) > 0.1 ||
          Math.abs(i.transform[2] ?? 0) > 0.1,
      )
    )
      throw new Error('UNSUPPORTED_PDF_LAYOUT');
    items.sort((a, b) =>
      Math.abs((b.transform[5] ?? 0) - (a.transform[5] ?? 0)) > 3
        ? (b.transform[5] ?? 0) - (a.transform[5] ?? 0)
        : (a.transform[4] ?? 0) - (b.transform[4] ?? 0),
    );
    const lines: {
      y: number;
      height: number;
      cells: { x: number; end: number; text: string }[];
    }[] = [];
    for (const item of items) {
      characters += item.str.length;
      if (characters > maxCharacters) throw new Error('PDF_TEXT_LIMIT');
      const x = item.transform[4] ?? 0,
        y = item.transform[5] ?? 0;
      let line = lines.at(-1);
      if (!line || Math.abs(line.y - y) > 3) {
        line = { y, height: Math.max(item.height, 8), cells: [] };
        lines.push(line);
      }
      const last = line.cells.at(-1);
      if (last && x - last.end < Math.max(item.height * 1.5, 12)) {
        const gap = x - last.end;
        const needsSpace =
          gap > Math.max(0.5, Math.min(item.height, line.height) * 0.12) &&
          !/\s$/.test(last.text) &&
          !/^\s/.test(item.str);
        last.text += (needsSpace ? ' ' : '') + item.str;
        last.end = Math.max(last.end, x + item.width);
      } else line.cells.push({ x, end: x + item.width, text: item.str });
    }
    let paragraph = '';
    const flush = () => {
      if (paragraph.trim())
        blocks.push({ pageNumber, text: paragraph.trim(), kind: 'paragraph' });
      paragraph = '';
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const next = lines[i + 1],
        after = lines[i + 2];
      const aligned = (other: typeof line | undefined) =>
        other &&
        other.cells.length === line.cells.length &&
        line.cells.every((c, j) => Math.abs(c.x - other.cells[j]!.x) < 10);
      // Supported tables have a header plus at least two rows aligned at repeated column starts.
      if (line.cells.length >= 2 && aligned(next) && aligned(after)) {
        flush();
        const headers = line.cells.map((c) => c.text.trim());
        let end = i + 1;
        while (end < lines.length && aligned(lines[end])) end++;
        const rows: string[] = ['Columns: ' + headers.join(' | ')];
        for (let row = i + 1; row < end; row++)
          rows.push(
            lines[row]!.cells.map(
              (c, j) => `${headers[j]}: ${c.text.trim()}`,
            ).join(' | '),
          );
        blocks.push({ pageNumber, text: rows.join('\n'), kind: 'table' });
        i = end - 1;
      } else {
        if (i > 0 && lines[i - 1]!.y - line.y > line.height * 1.8) flush();
        paragraph +=
          (paragraph ? ' ' : '') + line.cells.map((c) => c.text).join(' | ');
      }
    }
    flush();
    page.cleanup();
  }
  const pageCount = pdf.numPages;
  await task.destroy();
  if (
    !blocks.length ||
    blocks.reduce((n, b) => n + b.text.replace(/\s/g, '').length, 0) < 20
  )
    throw new Error('SCANNED_OR_EMPTY_PDF');
  if (blocks.reduce((n, b) => n + b.text.length, 0) > maxCharacters)
    throw new Error('PDF_TEXT_LIMIT');
  const chunks = chunkPdf({ pageCount, blocks }, chunkConfig);
  process.stdout.write(JSON.stringify({ pageCount, chunks }));
} catch (error) {
  const code =
    error instanceof IngestionError
      ? error.code
      : error instanceof Error &&
          [
            'PDF_PAGE_LIMIT',
            'PDF_TEXT_LIMIT',
            'SCANNED_OR_EMPTY_PDF',
            'UNSUPPORTED_PDF_LAYOUT',
          ].includes(error.message)
        ? error.message
        : 'INVALID_OR_ENCRYPTED_PDF';
  process.stdout.write(JSON.stringify({ error: code }));
  process.exitCode = 1;
}
