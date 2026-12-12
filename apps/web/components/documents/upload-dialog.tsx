'use client';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Check, FileText, LoaderCircle, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { uploadDocument } from '@/lib/documents/upload';
import { api, errorMessage } from '@/lib/api/client';
import type { Document } from '@/lib/api/schemas';
import { useWorkspace } from '@/components/workspace/provider';
import { fileSize, Notice } from '@/components/workspace/common';
const accepted = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  status: z.literal('ACCEPTED'),
});
export function UploadDialog({
  document,
  onClose,
}: {
  document?: Document | undefined;
  onClose: () => void;
}) {
  const { refresh } = useWorkspace();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const intent = useRef<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const key = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function select(candidate?: File) {
    if (!candidate || busy) return;
    if (
      candidate.type !== 'application/pdf' ||
      candidate.size < 1 ||
      candidate.size > 25000000 ||
      candidate.name.length > 200
    ) {
      setFailure(
        'Choose a PDF up to 25 MB with a filename of 200 characters or fewer.',
      );
      return;
    }
    key.current = crypto.randomUUID();
    intent.current = null;
    setConfirming(false);
    setFile(candidate);
    setFailure(null);
  }
  async function submit() {
    if (!file || busy) return;
    const current = new AbortController();
    controller.current = current;
    setBusy(true);
    setFailure(null);
    try {
      if (confirming && intent.current) {
        setStage('Checking upload…');
        await api(`uploads/${intent.current}/complete`, accepted, {
          method: 'POST',
          body: {},
          signal: current.signal,
        });
      } else {
        await uploadDocument(file, {
          documentId: document?.id,
          idempotencyKey: key.current ?? undefined,
          signal: current.signal,
          onStage: (value) => {
            setStage(value);
            if (value === 'Confirming upload…') setConfirming(true);
          },
          onIntent: (id) => {
            intent.current = id;
          },
        });
      }
      if (current.signal.aborted) return;
      setDone(true);
      await refresh();
    } catch (error) {
      if (!current.signal.aborted) setFailure(errorMessage(error));
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }
  return (
    <Modal
      title={document ? 'Replace document' : 'Add to your library'}
      onClose={onClose}
      busy={busy}
    >
      <div className="space-y-5 p-6">
        {done ? (
          <div role="status" className="py-8 text-center">
            <span className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Check />
            </span>
            <h3 className="text-lg font-semibold">
              Your document is on its way
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              We’re preparing it for questions. Its status will update
              automatically in your library.
            </p>
            <Button className="mt-6" onClick={onClose}>
              Back to workspace
            </Button>
          </div>
        ) : (
          <>
            {document && (
              <p className="text-sm leading-6 text-muted-foreground">
                Upload a new PDF for{' '}
                <strong className="break-words text-foreground">
                  {document.name}
                </strong>
                . Once accepted, the old version stops answering questions.
                Earlier answers will be marked outdated.
              </p>
            )}
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label="Choose a PDF"
              disabled={busy}
              onChange={(e) => select(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={busy || confirming}
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!confirming) select(e.dataTransfer.files[0]);
              }}
              className="flex w-full flex-col items-center rounded-xl border-2 border-dashed bg-muted/25 px-6 py-10 text-center transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
            >
              <span className="mb-4 flex size-12 items-center justify-center rounded-xl border bg-card text-primary">
                {file ? <FileText /> : <UploadCloud />}
              </span>
              <span className="max-w-full break-words text-sm font-medium">
                {file?.name ?? 'Drop your PDF here'}
              </span>
              <span className="mt-2 text-xs text-muted-foreground">
                {file
                  ? `${fileSize(file.size)} · Click to choose a different file`
                  : 'or click to browse · PDF up to 25 MB'}
              </span>
            </button>
            <p className="text-xs leading-5 text-muted-foreground">
              Text-based PDFs, up to 300 pages. Scanned documents need OCR and
              aren’t supported yet. Relevant excerpts are sent to our AI
              provider when processing and answering questions.
            </p>
            {failure && (
              <Notice>
                {failure}
                {confirming &&
                  ' The transfer finished; retrying checks the same upload rather than creating another document.'}
              </Notice>
            )}
            <div className="flex justify-end gap-2 border-t pt-5">
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  void submit();
                }}
                disabled={!file || busy}
              >
                {busy ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <UploadCloud />
                )}
                {busy
                  ? stage
                  : confirming
                    ? 'Check upload again'
                    : document
                      ? 'Upload replacement'
                      : 'Upload document'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
