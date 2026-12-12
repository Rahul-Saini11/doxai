'use client';
import {
  AlertCircle,
  ArrowUpRight,
  Files,
  LoaderCircle,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Citation, Message } from '@/lib/api/schemas';
export function ChatMessage({
  message,
  onSource,
}: {
  message: Message;
  onSource: (citation: Citation) => void;
}) {
  const user = message.role === 'USER';
  const byIndex = new Map(
    message.citations.map((citation) => [citation.citationIndex, citation]),
  );
  return (
    <article
      className={`flex gap-3.5 ${user ? 'py-5' : 'py-6'}`}
      aria-label={user ? 'Your question' : 'DoxAI answer'}
    >
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${user ? 'border bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground'}`}
      >
        {user ? 'You' : <Sparkles className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-center gap-2">
          <p className="text-sm font-semibold">{user ? 'You' : 'DoxAI'}</p>
          {!user && (
            <span className="text-[10px] text-muted-foreground">
              Document intelligence
            </span>
          )}
        </div>
        {message.status === 'OUTDATED' && !user && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />A source has
            changed. This earlier answer is outdated and is excluded from new
            answers.
          </div>
        )}
        {!user && message.status === 'PENDING' ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <LoaderCircle className="size-3.5 animate-spin" />
            Finding the evidence…
          </p>
        ) : !user && message.status === 'FAILED' ? (
          <p className="text-sm leading-6 text-muted-foreground">
            {message.errorCode === 'GENERATION_VALIDATION_FAILED'
              ? 'The generated answer failed citation checks. Please ask your question again.'
              : 'This answer could not be completed. You can ask your question again.'}
          </p>
        ) : (
          <div className="whitespace-pre-wrap break-words text-sm leading-7 text-foreground/90">
            {message.content.split(/(\[S\d+\])/g).map((part, index) => {
              const match = /^\[S(\d+)\]$/.exec(part);
              const citation = match
                ? byIndex.get(Number(match[1]))
                : undefined;
              return citation ? (
                <button
                  key={index}
                  type="button"
                  disabled={
                    !citation.sourceAvailable || message.status === 'OUTDATED'
                  }
                  onClick={() => onSource(citation)}
                  aria-label={`Open source ${citation.citationIndex}, ${citation.documentName}, page ${citation.pageNumber}`}
                  className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded border border-primary/15 bg-primary/5 px-1 align-baseline text-[10px] font-semibold leading-none text-primary hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground"
                >
                  {citation.citationIndex}
                </button>
              ) : (
                part
              );
            })}
          </div>
        )}
        {!user && message.status === 'INSUFFICIENT_EVIDENCE' && (
          <p className="mt-3 text-xs text-muted-foreground">
            Try a more specific question or select a different document.
          </p>
        )}
        {!user && message.citations.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Sources · {message.citations.length}
            </p>
            {message.citations.map((citation) => (
              <Button
                key={citation.id}
                variant="outline"
                className="h-auto max-w-full justify-start gap-2 rounded-lg px-3 py-2 text-left font-normal"
                onClick={() => onSource(citation)}
              >
                <Files className="size-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium">
                    {citation.documentName}
                  </span>
                  <span className="mt-1 block text-[10px] text-muted-foreground">
                    S{citation.citationIndex} · v{citation.versionNumber} · p.{' '}
                    {citation.pageNumber}
                    {!citation.sourceAvailable || message.status === 'OUTDATED'
                      ? ' · Source unavailable'
                      : ''}
                  </span>
                </span>
                <ArrowUpRight className="ml-2 size-3 shrink-0 text-muted-foreground" />
              </Button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
