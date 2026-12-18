'use client';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Quote,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { grantSchema, sourceSchema } from '@/lib/api/schemas';
import { Loading, Notice } from '@/components/workspace/common';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from 'pdfjs-dist';
export type ViewerTarget = {
  documentId?: string;
  versionId: string;
  documentName: string;
  versionNumber: number;
  pageNumber: number;
  citationId?: string;
  quote?: string;
};
const fileGrant = grantSchema.extend({ versionId: z.uuid() });
export function SourceViewer({
  target,
  onClose,
}: {
  target: ViewerTarget;
  onClose: () => void;
}) {
  const [page, setPage] = useState(target.pageNumber);
  const [pages, setPages] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const downloadRequest = useRef<AbortController | null>(null);
  useEffect(() => () => downloadRequest.current?.abort(), []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const pdf = useRef<PDFDocumentProxy | null>(null);
  const deadline = useRef(0);
  async function grant(signal: AbortSignal) {
    if (target.citationId) {
      const { citation } = await api(
        `citations/${target.citationId}`,
        z.object({ citation: sourceSchema }),
        { signal },
      );
      if (!citation.sourceAvailable || citation.versionId !== target.versionId)
        throw new ApiError('SOURCE_UNAVAILABLE', 409);
    }
    const data = await api(
      target.citationId
        ? `citations/${target.citationId}/file`
        : `documents/${target.documentId}/file`,
      fileGrant,
      { signal },
    );
    if (
      data.versionId !== target.versionId ||
      Date.parse(data.expiresAt) <= Date.now()
    )
      throw new ApiError('SOURCE_UNAVAILABLE', 409);
    return data;
  }
  useEffect(() => {
    const controller = new AbortController();
    let task: PDFDocumentLoadingTask | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      setLoading(true);
      setError(null);
      setExpired(false);
      setPages(0);
      try {
        const [access, lib] = await Promise.all([
          grant(controller.signal),
          import('pdfjs-dist'),
        ]);
        if (controller.signal.aborted) return;
        lib.GlobalWorkerOptions.workerSrc = '/pdfjs/6.5.438/pdf.worker.min.mjs';
        deadline.current = Date.parse(access.expiresAt);
        task = lib.getDocument({
          url: access.url,
          withCredentials: false,
          disableStream: true,
          disableAutoFetch: true,
          rangeChunkSize: 65536,
          enableXfa: false,
          disableWorkerRendering: true,
          maxImageSize: 16000000,
          canvasMaxAreaInBytes: 32000000,
          cMapUrl: '/pdfjs/6.5.438/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/6.5.438/standard_fonts/',
          wasmUrl: '/pdfjs/6.5.438/wasm/',
          iccUrl: '/pdfjs/6.5.438/iccs/',
          verbosity: 0,
        });
        timeout = setTimeout(() => {
          setError('The PDF took too long to load. Renew access to try again.');
          setLoading(false);
          void task?.destroy();
        }, 20000);
        const document = await task.promise;
        clearTimeout(timeout);
        if (controller.signal.aborted) {
          await task.destroy();
          return;
        }
        pdf.current = document;
        setPages(document.numPages);
        setPage((current) => Math.min(Math.max(current, 1), document.numPages));
        expiryTimer = setTimeout(
          () => {
            pdf.current = null;
            setExpired(true);
            setLoading(false);
            setText('');
            void task?.destroy();
          },
          Math.max(0, deadline.current - Date.now()),
        );
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(
            e instanceof ApiError
              ? errorMessage(e)
              : 'The PDF could not be displayed. Renew access to retry, or download the file.',
          );
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(expiryTimer);
      clearTimeout(timeout);
      pdf.current = null;
      void task?.destroy();
    };
    // Each revision obtains a new grant. The signed URL stays in this effect only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.versionId, target.citationId, revision]);
  useEffect(() => {
    if (!pages || expired || !pdf.current) return;
    let active = true;
    let render: RenderTask | undefined;
    const current = pdf.current;
    const draw = async () => {
      setLoading(true);
      setText('');
      try {
        const source = await current.getPage(page);
        if (!active || !canvas.current) return;
        const available = Math.max(
          250,
          Math.min(container.current?.clientWidth ?? 720, 900) - 32,
        );
        const scale = available / source.getViewport({ scale: 1 }).width;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = source.getViewport({ scale: scale * ratio });
        canvas.current.width = Math.floor(viewport.width);
        canvas.current.height = Math.floor(viewport.height);
        canvas.current.style.width = `${viewport.width / ratio}px`;
        canvas.current.style.height = 'auto';
        render = source.render({
          canvas: canvas.current,
          viewport,
          annotationMode: 0,
        });
        await render.promise;
        const content = await source.getTextContent();
        if (active)
          setText(
            content.items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' '),
          );
      } catch {
        if (active)
          setError(
            'This page could not be displayed. Renew access to try again.',
          );
      } finally {
        if (active) setLoading(false);
      }
    };
    void draw();
    return () => {
      active = false;
      render?.cancel();
    };
  }, [page, pages, expired, revision]);
  async function download() {
    const request = new AbortController();
    downloadRequest.current = request;
    setDownloading(true);
    setDownloadError(null);
    try {
      const access = await grant(
        AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
      );
      request.signal.throwIfAborted();
      const link = document.createElement('a');
      link.href = access.url;
      link.rel = 'noreferrer noopener';
      link.referrerPolicy = 'no-referrer';
      link.download = 'document.pdf';
      document.body.append(link);
      link.click();
      link.remove();
    } catch (e) {
      if (!request.signal.aborted) setDownloadError(errorMessage(e));
    } finally {
      if (!request.signal.aborted) setDownloading(false);
    }
  }
  return (
    <Modal title="Source document" onClose={onClose} wide>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-sm font-semibold">
              {target.documentName}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Version {target.versionNumber} · Page {target.pageNumber}
              {target.citationId && ' cited'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void download();
            }}
            disabled={downloading}
          >
            <Download />
            {downloading ? 'Authorizing…' : 'Download PDF'}
          </Button>
        </div>
        {target.quote && (
          <blockquote className="flex gap-3 rounded-lg border border-primary/10 bg-primary/5 p-4 text-sm leading-6">
            <Quote className="mt-1 size-4 shrink-0 text-primary" />
            <span className="break-words">{target.quote}</span>
          </blockquote>
        )}
        {error && <Notice>{error}</Notice>}
        {downloadError && <Notice>{downloadError}</Notice>}
        {expired || error ? (
          <div className="rounded-xl border bg-muted/30 p-8 text-center">
            <p className="mb-4 text-sm text-muted-foreground">
              {expired
                ? 'File access has expired. Renew to check that this source is still available.'
                : 'File access is checked each time you open or renew a source.'}
            </p>
            <Button variant="outline" onClick={() => setRevision((v) => v + 1)}>
              <RefreshCw />
              Renew access
            </Button>
          </div>
        ) : (
          <div
            ref={container}
            className="relative min-h-40 overflow-auto rounded-lg border bg-muted/50 p-4"
          >
            {loading && <Loading label="Opening PDF page…" />}
            <canvas
              ref={canvas}
              role="img"
              aria-label={`PDF page ${page} of ${target.documentName}`}
              className={
                loading ? 'hidden' : 'mx-auto max-w-full bg-white shadow-sm'
              }
            />
            <p className="sr-only">{text}</p>
          </div>
        )}
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={loading || expired || !!error || page <= 1}
            onClick={() => setPage((v) => v - 1)}
          >
            <ChevronLeft />
            Previous
          </Button>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            Page {page}
            {pages ? ` of ${pages}` : ''}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || expired || !!error || !pages || page >= pages}
            onClick={() => setPage((v) => v + 1)}
          >
            Next
            <ChevronRight />
          </Button>
        </div>
        <p className="text-[11px] leading-5 text-muted-foreground">
          File access lasts up to 60 seconds and is checked again on renewal. An
          issued link or active download cannot be recalled immediately. PDF
          scripts, forms, and interactive annotations are disabled in this
          viewer.
        </p>
      </div>
    </Modal>
  );
}
