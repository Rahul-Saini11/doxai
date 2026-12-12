import { AlertCircle, FileText, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
export function Notice({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="flex-1">{children}</div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
export function Loading({
  label = 'Loading your workspace…',
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 p-12 text-sm text-muted-foreground"
    >
      <LoaderCircle className="size-4 animate-spin" />
      {label}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-5 flex size-14 items-center justify-center rounded-2xl border bg-muted/50 text-primary">
        {icon ?? <FileText className="size-6" />}
      </div>
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
export function StatusBadge({ status }: { status?: string | undefined }) {
  const labels: Record<string, string> = {
    READY: 'Ready',
    PENDING: 'Queued',
    PROCESSING: 'Processing',
    FAILED: 'Needs attention',
    SUPERSEDED: 'Replaced',
  };
  return (
    <Badge
      variant="outline"
      className={
        status === 'READY'
          ? 'border-primary/15 bg-primary/5 text-primary'
          : status === 'FAILED'
            ? 'border-destructive/20 bg-destructive/5 text-destructive'
            : 'text-muted-foreground'
      }
    >
      <span
        className={`size-1.5 rounded-full ${status === 'READY' ? 'bg-primary' : status === 'FAILED' ? 'bg-destructive' : 'bg-muted-foreground'}`}
      />
      {labels[status ?? ''] ?? 'No version'}
    </Badge>
  );
}
export function fileSize(size?: number) {
  return size
    ? size < 1000000
      ? `${(size / 1000).toFixed(0)} KB`
      : `${(size / 1000000).toFixed(1)} MB`
    : '—';
}
export function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date));
}
