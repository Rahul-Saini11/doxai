'use client';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import Link from 'next/link';
import {
  Download,
  FileText,
  History,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useWorkspace } from '@/components/workspace/provider';
import {
  dateLabel,
  EmptyState,
  fileSize,
  Loading,
  Notice,
  StatusBadge,
} from '@/components/workspace/common';
import { UploadDialog } from './upload-dialog';
import { api } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { versionSchema, type Document, type Version } from '@/lib/api/schemas';
import {
  SourceViewer,
  type ViewerTarget,
} from '@/components/sources/source-viewer';
function VersionHistory({
  document,
  onClose,
}: {
  document: Document;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void api(
      `documents/${document.id}/versions`,
      z.object({ versions: z.array(versionSchema) }),
      { signal: controller.signal },
    )
      .then((data) => setVersions(data.versions))
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [document.id]);
  return (
    <Modal title="Version history" onClose={onClose}>
      <div className="p-6">
        <p className="mb-5 break-words text-sm font-medium">{document.name}</p>
        {error ? (
          <Notice>{error}</Notice>
        ) : !versions ? (
          <Loading />
        ) : (
          <div className="space-y-3">
            {versions.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-4"
              >
                <div>
                  <p className="text-sm font-medium">
                    Version {v.versionNumber}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {dateLabel(v.createdAt)} · {fileSize(v.fileSize)}
                    {v.pageCount ? ` · ${v.pageCount} pages` : ''}
                  </p>
                </div>
                <StatusBadge status={v.status} />
              </div>
            ))}
          </div>
        )}
        <p className="mt-5 text-xs leading-5 text-muted-foreground">
          Only the active, ready version can supply answers or file access.
          Historical citation details remain visible when a source becomes
          unavailable.
        </p>
      </div>
    </Modal>
  );
}
export function DocumentLibrary() {
  const { documents, loading, refresh } = useWorkspace();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [upload, setUpload] = useState<Document | 'new' | null>(null);
  const [history, setHistory] = useState<Document | null>(null);
  const [remove, setRemove] = useState<Document | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filtered = documents.filter(
    (d) =>
      d.name.toLowerCase().includes(search.toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'ready'
          ? d.latestVersion?.status === 'READY'
          : ['PENDING', 'PROCESSING'].includes(d.latestVersion?.status ?? ''))),
  );
  async function retry(doc: Document) {
    setBusy(doc.id);
    setError(null);
    try {
      await api(
        `documents/${doc.id}/retry`,
        z.object({ status: z.literal('ACCEPTED') }),
        { method: 'POST' },
      );
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow mb-2">Your knowledge, in one place</p>
          <h1 className="page-title">Document library</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            A home for the documents behind your next insight.
          </p>
        </div>
        <Button onClick={() => setUpload('new')}>
          <Plus />
          Upload document
        </Button>
      </div>
      {error && (
        <div className="mb-5">
          <Notice>{error}</Notice>
        </div>
      )}
      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b p-5">
          <div className="flex gap-1 rounded-lg bg-muted/70 p-1">
            {[
              { id: 'all', label: 'All documents' },
              { id: 'ready', label: 'Ready' },
              { id: 'processing', label: 'Processing' },
            ].map(({ id, label }) => (
              <Button
                key={id}
                variant="ghost"
                size="sm"
                aria-pressed={filter === id}
                className={
                  filter === id ? 'bg-card shadow-xs' : 'text-muted-foreground'
                }
                onClick={() => setFilter(id)}
              >
                {label}
                {id === 'all' && (
                  <span className="ml-1 text-[10px] text-muted-foreground">
                    {documents.length}
                  </span>
                )}
              </Button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find a document…"
              aria-label="Search documents"
              className="h-10 pl-9"
            />
          </div>
        </div>
        {loading ? (
          <Loading label="Opening your library…" />
        ) : !filtered.length ? (
          <EmptyState
            title={
              documents.length
                ? 'No documents found'
                : 'Your library starts with one PDF'
            }
            description={
              documents.length
                ? 'Try a different name or status filter.'
                : 'Bring a report, a research paper, or a handbook. We’ll make it easier to explore.'
            }
            action={
              !documents.length && (
                <Button onClick={() => setUpload('new')}>
                  <Upload />
                  Upload a PDF
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b bg-muted/30 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-6 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Added</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-muted/20">
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-primary/[0.035] text-primary">
                          <FileText className="size-5" />
                        </span>
                        <div className="min-w-0">
                          <p
                            className="max-w-64 truncate font-medium"
                            title={doc.name}
                          >
                            {doc.name}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {fileSize(doc.latestVersion?.fileSize)} · v
                            {doc.latestVersion?.versionNumber ?? '—'}
                            {doc.latestVersion?.pageCount
                              ? ` · ${doc.latestVersion.pageCount} pages`
                              : ''}
                          </p>
                          {doc.latestVersion?.status === 'FAILED' && (
                            <p className="mt-1 max-w-64 text-xs text-destructive">
                              Processing failed. Retry, or replace with a
                              text-based PDF.
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-5">
                      <StatusBadge status={doc.latestVersion?.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-5 text-xs text-muted-foreground">
                      {dateLabel(doc.createdAt)}
                    </td>
                    <td className="px-6 py-5">
                      <div className="flex items-center justify-end gap-0.5">
                        {doc.latestVersion?.status === 'FAILED' && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Retry ${doc.name}`}
                            disabled={busy !== null}
                            onClick={() => {
                              void retry(doc);
                            }}
                          >
                            <RefreshCw
                              className={busy === doc.id ? 'animate-spin' : ''}
                            />
                          </Button>
                        )}
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Chat with ${doc.name}`}
                        >
                          <Link href={`/chat?document=${doc.id}`}>
                            <MessageSquare />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Open ${doc.name}`}
                          disabled={
                            !doc.activeVersionId ||
                            doc.latestVersion?.status !== 'READY'
                          }
                          onClick={() =>
                            setViewer({
                              documentId: doc.id,
                              versionId: doc.activeVersionId!,
                              documentName: doc.name,
                              versionNumber: doc.latestVersion!.versionNumber,
                              pageNumber: 1,
                            })
                          }
                        >
                          <Download />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Version history for ${doc.name}`}
                          onClick={() => setHistory(doc)}
                        >
                          <History />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Replace ${doc.name}`}
                          onClick={() => setUpload(doc)}
                        >
                          <Upload />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${doc.name}`}
                          onClick={() => setRemove(doc)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-4 text-xs text-muted-foreground">
          <span>{documents.length} of 50 documents · PDFs up to 25 MB</span>
          <span>Processing status updates automatically</span>
        </div>
      </section>
      <p className="mt-5 flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <FileText className="mt-0.5 size-3.5 shrink-0" />
        Your documents are private to your account. Only ready documents can be
        used as sources.
      </p>
      {upload && (
        <UploadDialog
          document={upload === 'new' ? undefined : upload}
          onClose={() => setUpload(null)}
        />
      )}
      {history && (
        <VersionHistory document={history} onClose={() => setHistory(null)} />
      )}
      {viewer && (
        <SourceViewer target={viewer} onClose={() => setViewer(null)} />
      )}
      {remove && (
        <Modal title="Delete document" onClose={() => setRemove(null)}>
          <div className="space-y-5 p-6">
            <p className="break-words text-sm">
              Delete <strong>{remove.name}</strong>?
            </p>
            <p className="text-sm leading-6 text-muted-foreground">
              Deleting a document also removes whole conversations that used it,
              including answers that inherited its context. Existing file links
              may remain usable briefly; downloaded files cannot be recalled.
            </p>
            <Notice>
              Document deletion is not available yet. Your document has not been
              deleted.
            </Notice>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemove(null)}>
                Keep document
              </Button>
              <Button variant="destructive" disabled>
                Delete unavailable
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
