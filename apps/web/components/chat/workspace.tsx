'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Files,
  LoaderCircle,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Quote,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/modal';
import { useWorkspace } from '@/components/workspace/provider';
import { Loading, Notice } from '@/components/workspace/common';
import { api } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import {
  conversationSchema,
  messageSchema,
  messagesSchema,
  sourceSchema,
  type Citation,
  type Message,
  type Source,
} from '@/lib/api/schemas';
import { ChatMessage } from './message';
import {
  SourceViewer,
  type ViewerTarget,
} from '@/components/sources/source-viewer';
type Submission = {
  requestId: string;
  question: string;
  documentIds?: string[];
  conversationId: string;
};
function mergeMessages(existing: Message[], incoming: Message[]) {
  const map = new Map(existing.map((message) => [message.id, message]));
  for (const message of incoming) map.set(message.id, message);
  return [...map.values()].sort(
    (a, b) => a.turnNumber - b.turnNumber || a.position - b.position,
  );
}
export function ChatWorkspace({
  conversationId,
  initialDocument,
}: {
  conversationId?: string;
  initialDocument?: string | undefined;
}) {
  const router = useRouter();
  const { documents, conversations, refresh } = useWorkspace();
  const [localId, setLocalId] = useState<string | undefined>();
  const id = conversationId ?? localId;
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(!!conversationId);
  const [cursor, setCursor] = useState<string | null>(null);
  const [olderBusy, setOlderBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [selected, setSelected] = useState<string[]>(
    initialDocument ? [initialDocument] : [],
  );
  const [selectionMode, setSelectionMode] = useState<'all' | 'selected'>(
    initialDocument ? 'selected' : 'all',
  );
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryTurn, setRetryTurn] = useState<Submission | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const [showPanel, setShowPanel] = useState(true);
  const [remove, setRemove] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const active = useRef(true);
  const sending = useRef(false);
  const sourceRequest = useRef<AbortController | null>(null);
  const didPaginate = useRef(false);
  const documentRevision = documents
    .map(
      (doc) => `${doc.id}:${doc.activeVersionId}:${doc.latestVersion?.status}`,
    )
    .sort()
    .join('|');
  const displayedRevision = useRef(documentRevision);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const ready = documents.filter(
    (doc) =>
      doc.latestVersion?.status === 'READY' &&
      doc.activeVersionId === doc.latestVersion.id,
  );
  const invalidSelection =
    selectionMode === 'selected' &&
    (selected.length === 0 ||
      selected.some((docId) => !ready.some((d) => d.id === docId)));
  const hasPending = messages.some((message) => message.status === 'PENDING');
  const title =
    conversations.find((chat) => chat.id === id)?.title ?? 'New conversation';
  const load = useCallback(
    (signal?: AbortSignal) => {
      if (!id) return Promise.resolve();
      return api(`conversations/${id}/messages`, messagesSchema, { signal })
        .then((page) => {
          if (active.current && !signal?.aborted) {
            const changed = displayedRevision.current !== documentRevision;
            setMessages((current) =>
              changed ? page.messages : mergeMessages(current, page.messages),
            );
            if (changed) {
              displayedRevision.current = documentRevision;
              didPaginate.current = false;
              setSource(null);
              setViewer(null);
            }
            if (!didPaginate.current) setCursor(page.nextCursor);
          }
        })
        .catch((e: unknown) => {
          if (!signal?.aborted && active.current) {
            setError(errorMessage(e));
            if (e instanceof ApiError && e.status === 404) {
              setMessages([]);
              setSource(null);
            }
          }
        })
        .finally(() => {
          if (!signal?.aborted && active.current) setLoading(false);
        });
    },
    [id, documentRevision],
  );
  useEffect(() => {
    active.current = true;
    const request = new AbortController();
    if (!sending.current) void load(request.signal);
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible' && !sending.current)
          void load(request.signal);
      },
      hasPending ? 4000 : 15000,
    );
    return () => {
      request.abort();
      clearInterval(timer);
    };
  }, [load, hasPending]);
  useEffect(
    () => () => {
      active.current = false;
      controller.current?.abort();
      sourceRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, pending]);
  async function older() {
    if (!id || !cursor) return;
    setOlderBusy(true);
    try {
      const page = await api(
        `conversations/${id}/messages?before=${cursor}`,
        messagesSchema,
      );
      if (active.current) {
        setMessages((current) => mergeMessages(current, page.messages));
        didPaginate.current = true;
        setCursor(page.nextCursor);
      }
    } catch (e) {
      if (active.current) setError(errorMessage(e));
    } finally {
      if (active.current) setOlderBusy(false);
    }
  }
  async function submit(retry?: Submission) {
    if (sending.current || (!retry && (!question.trim() || invalidSelection)))
      return;
    if (!retry && new TextEncoder().encode(question.trim()).length > 4000) {
      setError('Keep your question within 4,000 bytes.');
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    setRetryTurn(null);
    const request = new AbortController();
    controller.current = request;
    let submission = retry;
    try {
      let currentId = retry?.conversationId ?? id;
      if (!currentId) {
        const created = await api(
          'conversations',
          z.object({ conversation: conversationSchema }),
          {
            method: 'POST',
            body: { title: question.trim().slice(0, 100) },
            signal: request.signal,
          },
        );
        currentId = created.conversation.id;
        setLocalId(currentId);
        void refresh();
      }
      submission ??= {
        conversationId: currentId,
        requestId: crypto.randomUUID(),
        question: question.trim(),
        ...(selectionMode === 'selected' ? { documentIds: [...selected] } : {}),
      };
      setPending(submission.question);
      setQuestion('');
      const result = await api(
        `conversations/${currentId}/messages`,
        z.object({ message: messageSchema, replayed: z.boolean() }),
        {
          method: 'POST',
          body: {
            requestId: submission.requestId,
            question: submission.question,
            ...(submission.documentIds
              ? { documentIds: submission.documentIds }
              : {}),
          },
          timeout: 60000,
          signal: request.signal,
        },
      );
      if (active.current) {
        setMessages((current) => mergeMessages(current, [result.message]));
        const page = await api(
          `conversations/${currentId}/messages`,
          messagesSchema,
          { signal: request.signal },
        );
        setMessages((current) => mergeMessages(current, page.messages));
        setCursor(page.nextCursor);
        void refresh();
        if (!conversationId) router.replace(`/chat/${currentId}`);
      }
    } catch (e) {
      if (active.current && !request.signal.aborted) {
        setError(errorMessage(e));
        if (submission)
          setRetryTurn(
            e instanceof ApiError && e.code === 'GENERATION_VALIDATION_FAILED'
              ? { ...submission, requestId: crypto.randomUUID() }
              : submission,
          );
        void load();
      }
    } finally {
      sending.current = false;
      if (active.current) {
        setBusy(false);
        setPending(null);
        input.current?.focus();
      }
    }
  }
  async function openSource(citation: Citation) {
    sourceRequest.current?.abort();
    const request = new AbortController();
    sourceRequest.current = request;
    setSourceBusy(true);
    setShowPanel(true);
    setSource(null);
    setError(null);
    try {
      const result = await api(
        `citations/${citation.id}`,
        z.object({ citation: sourceSchema }),
        { signal: request.signal },
      );
      if (!request.signal.aborted) setSource(result.citation);
    } catch (e) {
      if (!request.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!request.signal.aborted) setSourceBusy(false);
    }
  }
  async function deleteConversation() {
    if (!id) return;
    setBusy(true);
    try {
      await api(`conversations/${id}`, z.object({ deleted: z.literal(true) }), {
        method: 'DELETE',
      });
      await refresh();
      router.push('/chat');
    } catch (e) {
      setError(errorMessage(e));
      setRemove(false);
      setBusy(false);
    }
  }
  function toggle(docId: string) {
    setSelectionMode('selected');
    setSelected((current) =>
      current.includes(docId)
        ? current.filter((value) => value !== docId)
        : current.length < 5
          ? [...current, docId]
          : current,
    );
  }
  return (
    <div className="flex min-h-[calc(100svh-76px)] flex-col xl:h-[calc(100svh-76px)] xl:min-h-0 xl:flex-row">
      <section className="flex min-w-0 flex-1 flex-col bg-card">
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquare className="size-4 shrink-0 text-primary" />
            <h1 className="truncate text-sm font-medium">{title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {id && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Delete conversation"
                disabled={busy || hasPending}
                onClick={() => setRemove(true)}
              >
                <Trash2 className="size-4 text-muted-foreground" />
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              aria-label="New conversation"
            >
              <Link href="/chat">
                <Plus />
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={
                showPanel ? 'Hide sources panel' : 'Show sources panel'
              }
              aria-expanded={showPanel}
              onClick={() => setShowPanel((current) => !current)}
            >
              {showPanel ? <PanelRightClose /> : <PanelRightOpen />}
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 sm:px-8">
          <div className="mx-auto max-w-3xl pb-4">
            {loading ? (
              <Loading label="Opening your conversation…" />
            ) : messages.length === 0 && !pending ? (
              <div className="mx-auto flex min-h-[45svh] max-w-xl flex-col items-center justify-center py-12 text-center">
                <span className="mb-6 flex size-14 items-center justify-center rounded-2xl border border-primary/15 bg-primary/5 text-primary">
                  <Sparkles className="size-6" />
                </span>
                <p className="eyebrow mb-3">Let’s connect the dots</p>
                <h2 className="text-3xl font-semibold leading-tight tracking-tight">
                  What’s on your mind?
                </h2>
                <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
                  Ask a question, follow a thought, or find the detail you’ve
                  been looking for. We’ll bring the sources.
                </p>
                <div className="mt-8 grid w-full gap-2.5 text-left sm:grid-cols-2">
                  {[
                    { icon: Search, question: 'What are the key takeaways?' },
                    {
                      icon: Quote,
                      question: 'What evidence supports the main conclusion?',
                    },
                    {
                      icon: Files,
                      question: 'Where do these documents agree or differ?',
                    },
                    {
                      icon: FileText,
                      question: 'What important details should I know?',
                    },
                  ].map(({ icon: Icon, question: suggestion }) => (
                    <button
                      key={suggestion}
                      onClick={() => {
                        setQuestion(suggestion);
                        input.current?.focus();
                      }}
                      className="group flex items-start gap-3 rounded-xl border bg-background/50 p-4 text-left text-xs leading-5 transition-colors hover:border-primary/30 hover:bg-accent/40"
                    >
                      <Icon className="mt-0.5 size-4 shrink-0 text-primary/70" />
                      {suggestion}
                      <ArrowRight className="ml-auto mt-0.5 size-3 shrink-0 opacity-30 group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {cursor && (
                  <div className="py-4 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void older();
                      }}
                      disabled={olderBusy}
                    >
                      {olderBusy ? (
                        <LoaderCircle className="animate-spin" />
                      ) : (
                        <ChevronDown className="rotate-180" />
                      )}
                      Load earlier messages
                    </Button>
                  </div>
                )}
                <div className="divide-y divide-border/60">
                  {messages.map((message) => (
                    <ChatMessage
                      key={message.id}
                      message={message}
                      onSource={(citation) => {
                        void openSource(citation);
                      }}
                    />
                  ))}
                </div>
              </>
            )}
            {pending && (
              <div role="status" className="space-y-5 py-5">
                <p className="rounded-xl bg-muted/60 p-4 text-sm">{pending}</p>
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin text-primary" />
                  Reading your sources and checking the evidence…
                </p>
              </div>
            )}
            <div ref={end} />
          </div>
        </div>
        <div className="shrink-0 px-5 pb-5 pt-2 sm:px-8">
          <div className="mx-auto max-w-3xl">
            {error && (
              <div className="mb-3">
                <Notice>{error}</Notice>
              </div>
            )}
            {retryTurn && (
              <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border p-3 text-xs text-muted-foreground">
                <span>Check the previous request before sending it again.</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    void submit(retryTurn);
                  }}
                >
                  Check answer
                </Button>
              </div>
            )}
            {ready.length === 0 && (
              <p className="mb-3 text-xs text-muted-foreground">
                Upload a PDF and wait for it to be ready to get grounded
                answers.{' '}
                <Link
                  href="/documents"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Open your library
                </Link>
              </p>
            )}
            {invalidSelection && (
              <p role="status" className="mb-3 text-xs text-destructive">
                Choose 1–5 ready documents, or use all ready documents.
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className="rounded-xl border bg-card p-3 shadow-sm focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/5"
            >
              <label htmlFor="question" className="sr-only">
                Ask your documents a question
              </label>
              <Textarea
                id="question"
                ref={input}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    if (!busy && !hasPending) void submit();
                  }
                }}
                placeholder="Ask your documents anything…"
                maxLength={2000}
                disabled={busy || hasPending}
                className="min-h-[62px] resize-none border-0 px-1 py-2 leading-6 shadow-none focus-visible:ring-0"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
                  <Files className="size-3.5" />
                  {selectionMode === 'all'
                    ? `${ready.length} ready documents`
                    : `${selected.length} selected`}
                  <span className="hidden sm:inline">
                    {' '}
                    · Shift + Enter for a new line
                  </span>
                </span>
                <Button
                  type="submit"
                  size="icon-sm"
                  aria-label="Send question"
                  disabled={
                    !question.trim() || busy || hasPending || invalidSelection
                  }
                >
                  {busy ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <ArrowUp />
                  )}
                </Button>
              </div>
            </form>
            <p className="mt-2.5 text-center text-[10px] leading-5 text-muted-foreground">
              Answers are AI-generated and may be incomplete. Check the cited
              sources.
            </p>
          </div>
        </div>
      </section>
      {showPanel && (
        <aside
          aria-label="Documents and sources"
          className="w-full shrink-0 border-t bg-background xl:w-[310px] xl:overflow-y-auto xl:border-l xl:border-t-0"
        >
          <div className="border-b px-5 py-5">
            <h2 className="text-sm font-semibold">Knowledge context</h2>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              Choose what goes into your conversation.
            </p>
          </div>
          <div className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Documents
              </h3>
              <Link
                href="/documents"
                className="text-[11px] text-primary hover:underline"
              >
                Manage
                <ArrowRight className="ml-1 inline size-3" />
              </Link>
            </div>
            <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-lg border bg-card p-3 text-xs">
              <input
                type="radio"
                name="context"
                checked={selectionMode === 'all'}
                onChange={() => {
                  setSelectionMode('all');
                  setSelected([]);
                }}
                disabled={busy || hasPending}
                className="accent-primary"
              />
              <span className="flex-1 font-medium">All ready documents</span>
              <span className="text-muted-foreground">{ready.length}</span>
            </label>
            <p className="mb-3 text-[10px] text-muted-foreground">
              Or choose up to 5 specific documents.
            </p>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {documents.map((doc) => {
                const usable = ready.some((d) => d.id === doc.id);
                const checked =
                  selectionMode === 'selected' && selected.includes(doc.id);
                return (
                  <label
                    key={doc.id}
                    className={`flex items-center gap-2.5 rounded-lg border bg-card p-3 ${checked ? 'border-primary/30' : ''} ${!usable ? 'opacity-60' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(doc.id)}
                      disabled={
                        busy ||
                        hasPending ||
                        (!usable && !checked) ||
                        (!checked &&
                          selected.length >= 5 &&
                          selectionMode === 'selected')
                      }
                      className="size-3.5 accent-primary"
                    />
                    <FileText className="size-4 shrink-0 text-primary/60" />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">
                        {doc.name}
                      </span>
                      <span className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                        {usable ? (
                          <>
                            <Check className="size-3 text-primary" />
                            Ready
                          </>
                        ) : doc.latestVersion?.status === 'FAILED' ? (
                          'Needs attention'
                        ) : (
                          'Processing'
                        )}{' '}
                        · v{doc.latestVersion?.versionNumber ?? '—'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {documents.length === 0 && (
              <div className="rounded-xl border border-dashed p-5 text-center">
                <Files className="mx-auto mb-3 size-6 text-muted-foreground/50" />
                <p className="text-xs leading-5 text-muted-foreground">
                  Your library is empty. Add a PDF to begin.
                </p>
                <Button asChild variant="link" size="sm">
                  <Link href="/documents">Upload a document</Link>
                </Button>
              </div>
            )}
          </div>
          <div className="border-t p-5">
            <h3 className="mb-4 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Source inspector
            </h3>
            {sourceBusy ? (
              <Loading label="Checking source…" />
            ) : source ? (
              <div className="rounded-xl border bg-card p-4">
                <div className="mb-3 flex items-center gap-2 text-primary">
                  <Quote className="size-4" />
                  <span className="text-[10px] font-semibold">
                    SOURCE {source.citationIndex}
                  </span>
                </div>
                <p className="break-words text-sm font-medium">
                  {source.documentName}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Version {source.versionNumber} · Page {source.pageNumber}
                </p>
                <blockquote className="my-4 break-words border-l-2 border-primary/20 pl-3 text-xs leading-6 text-muted-foreground">
                  {source.quote}
                </blockquote>
                {source.sourceAvailable ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() =>
                      setViewer({ ...source, citationId: source.id })
                    }
                  >
                    Open cited page
                    <ArrowRight />
                  </Button>
                ) : (
                  <p
                    role="status"
                    className="text-xs leading-5 text-muted-foreground"
                  >
                    This source is no longer available. The document or an
                    inherited source has changed. No file access will be
                    requested.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed px-5 py-8 text-center">
                <Quote className="mx-auto mb-3 size-6 text-muted-foreground/40" />
                <p className="text-xs leading-5 text-muted-foreground">
                  Every insight has a starting point.
                  <br />
                  Select a citation to explore its source.
                </p>
              </div>
            )}
          </div>
        </aside>
      )}
      {viewer && (
        <SourceViewer target={viewer} onClose={() => setViewer(null)} />
      )}
      {remove && (
        <Modal
          title="Delete conversation?"
          onClose={() => setRemove(false)}
          busy={busy}
        >
          <div className="space-y-5 p-6">
            <p className="text-sm leading-6 text-muted-foreground">
              This permanently removes this conversation and its messages. Your
              documents will stay in your library.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setRemove(false)}
              >
                Keep conversation
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  void deleteConversation();
                }}
              >
                Delete conversation
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
