'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Files,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspace } from './provider';
import { Loading, Notice } from './common';
import { cn } from '@/lib/utils';
import { SignInButton, SignOutButton } from './auth-actions';
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link
      href="/"
      className={cn(
        'inline-flex items-center gap-2.5 text-xl font-semibold tracking-tight',
        light && 'text-white',
      )}
      aria-label="DoxAI home"
    >
      <span
        className={cn(
          'flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground',
          light && 'bg-white/10',
        )}
      >
        <Files className="size-5" />
      </span>
      DoxAI
      <span className="ml-0.5 rounded border border-current/20 px-1.5 py-0.5 text-[9px] font-medium tracking-widest opacity-55">
        BETA
      </span>
    </Link>
  );
}
function subscribeMobile(callback: () => void) {
  const query = window.matchMedia('(max-width: 1023px)');
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}
export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { session, checking, conversations, error, refresh } = useWorkspace();
  const [open, setOpen] = useState(false);
  const mobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia('(max-width: 1023px)').matches,
    () => false,
  );
  const navigation = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobile || !open) return;
    const menuButton = menu.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    navigation.current?.querySelector<HTMLElement>('a, button')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      menuButton?.focus();
    };
  }, [mobile, open]);
  const links = [
    { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { href: '/documents', label: 'Documents', icon: Files },
    { href: '/chat', label: 'Chat workspace', icon: MessageSquare },
  ];
  const section = pathname.startsWith('/chat')
    ? 'Chat workspace'
    : pathname.startsWith('/documents')
      ? 'Documents'
      : 'Overview';
  return (
    <div className="min-h-svh lg:pl-60">
      <a
        href="#main-content"
        className="sr-only z-50 rounded bg-card p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      {open && (
        <button
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={navigation}
        inert={mobile && !open}
        role={mobile && open ? 'dialog' : undefined}
        aria-modal={mobile && open ? true : undefined}
        onKeyDown={(event) => {
          if (!mobile || !open) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            setOpen(false);
          }
          if (event.key !== 'Tab') return;
          const controls = [
            ...event.currentTarget.querySelectorAll<HTMLElement>(
              'a[href], button:not(:disabled)',
            ),
          ];
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        aria-label="Workspace navigation"
        className={cn(
          'sidebar fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-sidebar px-5 py-7 text-sidebar-foreground transition-transform lg:translate-x-0',
          !open && '-translate-x-full',
        )}
      >
        <div className="mb-9 flex items-center justify-between">
          <Brand light />
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-white lg:hidden"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>
        <Button
          asChild
          className="mb-8 w-full justify-start rounded-lg border border-white/15 bg-white/10 text-white hover:bg-white/20"
        >
          <Link href="/chat" onClick={() => setOpen(false)}>
            <Plus />
            New conversation
          </Link>
        </Button>
        <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">
          Workspace
        </p>
        <nav className="space-y-1">
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              aria-current={pathname.startsWith(href) ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] text-white/65 transition-colors hover:bg-white/5 hover:text-white',
                pathname.startsWith(href) && 'bg-white/10 text-white',
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-9 flex min-h-0 flex-1 flex-col">
          <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">
            Recent conversations
          </p>
          <div className="space-y-0.5 overflow-y-auto">
            {conversations.map((chat) => (
              <Link
                key={chat.id}
                href={`/chat/${chat.id}`}
                onClick={() => setOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-white/60 hover:bg-white/5 hover:text-white',
                  pathname.endsWith(chat.id) && 'bg-white/10 text-white',
                )}
              >
                <MessageSquare className="size-3.5 shrink-0" />
                <span className="truncate">{chat.title}</span>
              </Link>
            ))}
            {conversations.length === 0 && (
              <p className="px-3 text-xs leading-5 text-white/35">
                Your conversations will
                <br />
                feel at home here.
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.035] p-3.5">
          <ShieldCheck className="mb-2 size-4 text-emerald-300" />
          <p className="text-xs font-medium text-white/85">Private by design</p>
          <p className="mt-1 text-[11px] leading-5 text-white/45">
            Your documents stay in your workspace. Context is processed by AI to
            answer questions.
          </p>
        </div>
        <div className="mt-5 flex items-center gap-2.5 border-t border-white/10 pt-5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">
            {session?.user.name.charAt(0).toUpperCase() ?? 'D'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-white/85">
              {session?.user.name ?? 'Your workspace'}
            </p>
            <p className="mt-0.5 text-[10px] text-white/40">Personal account</p>
          </div>
          {session && <SignOutButton />}
        </div>
      </aside>
      <header
        inert={mobile && open}
        className="flex h-[76px] items-center justify-between border-b bg-card/80 px-5 sm:px-9"
      >
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon-sm"
            ref={menu}
            aria-label="Open navigation"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className="lg:hidden"
          >
            <Menu />
          </Button>
          <span className="text-sm text-muted-foreground">My workspace</span>
          <span className="text-border">/</span>
          <span className="text-sm font-medium">{section}</span>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-[11px] text-muted-foreground sm:flex">
          <span className="size-1.5 rounded-full bg-primary" />
          Personal workspace
        </span>
      </header>
      <main
        id="main-content"
        inert={mobile && open}
        className={
          pathname.startsWith('/chat')
            ? ''
            : 'mx-auto max-w-7xl p-5 sm:p-9 lg:p-10'
        }
      >
        {checking ? (
          <Loading label="Opening your workspace…" />
        ) : !session ? (
          <div className="mx-auto my-16 max-w-md rounded-2xl border bg-card p-9 text-center">
            <Sparkles className="mx-auto mb-5 size-7 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Your workspace awaits
            </h1>
            <p className="mb-6 mt-3 text-sm leading-6 text-muted-foreground">
              Sign in to upload documents, continue conversations, and explore
              your sources.
            </p>
            {error && (
              <p role="alert" className="mb-4 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-center">
              <SignInButton />
            </div>
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-5 px-5 pt-5">
                <Notice
                  onRetry={() => {
                    void refresh();
                  }}
                >
                  {error}
                </Notice>
              </div>
            )}
            {children}
          </>
        )}
      </main>
    </div>
  );
}
