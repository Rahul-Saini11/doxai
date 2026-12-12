'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Files,
  MessageSquare,
  Plus,
  Quote,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useWorkspace } from './provider';
import { dateLabel, EmptyState, Loading, StatusBadge } from './common';
import { UploadDialog } from '@/components/documents/upload-dialog';
export function Dashboard() {
  const { session, documents, conversations, loading } = useWorkspace();
  const [upload, setUpload] = useState(false);
  const ready = documents.filter(
    (d) =>
      d.latestVersion?.status === 'READY' &&
      d.activeVersionId === d.latestVersion.id,
  ).length;
  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow mb-2">A little clarity goes a long way</p>
          <h1 className="page-title">
            Welcome back
            {session?.user.name && session.user.name !== 'DoxAI user'
              ? `, ${session.user.name.split(' ')[0]}`
              : ''}
            .
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Pick up a conversation, or give your next document a voice.
          </p>
        </div>
        <Button onClick={() => setUpload(true)}>
          <Plus />
          Upload document
        </Button>
      </div>
      <section className="hero-panel relative mb-7 overflow-hidden rounded-2xl border border-primary/10 bg-accent/60 p-7 sm:p-9">
        <div className="pointer-events-none absolute -right-12 -top-24 size-80 rounded-full border-[45px] border-primary/[0.035]" />
        <div className="relative max-w-xl">
          <span className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-primary">
            <Sparkles className="size-4" />A conversation worth having
          </span>
          <h2 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">
            Less searching.
            <br />
            More understanding.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground">
            Ask questions across your PDFs. Get clear answers with citations
            that take you straight to the source.
          </p>
          <Button asChild className="mt-6">
            <Link href="/chat">
              Start a conversation
              <ArrowRight />
            </Link>
          </Button>
        </div>
        <div
          className="absolute bottom-8 right-10 hidden rotate-[-8deg] rounded-xl border bg-card p-5 shadow-sm xl:block"
          aria-hidden="true"
        >
          <Quote className="mb-4 size-6 text-primary/50" />
          <div className="mb-2 h-1.5 w-28 rounded bg-muted" />
          <div className="mb-2 h-1.5 w-36 rounded bg-muted" />
          <div className="h-1.5 w-20 rounded bg-primary/20" />
          <span className="mt-5 block text-[10px] font-medium text-primary">
            Every answer has a source.
          </span>
        </div>
      </section>
      <div className="mb-9 grid gap-4 sm:grid-cols-3">
        {[
          {
            label: 'Documents in your library',
            value: documents.length,
            icon: Files,
          },
          { label: 'Ready to explore', value: ready, icon: Quote },
          {
            label: 'Conversations',
            value: conversations.length,
            icon: MessageSquare,
          },
        ].map(({ label, value, icon: Icon }) => (
          <Card key={label} className="gap-0 rounded-xl py-5 shadow-none">
            <CardContent className="flex items-center gap-4 px-5">
              <span className="flex size-10 items-center justify-center rounded-xl border bg-muted/40">
                <Icon className="size-4 text-primary" />
              </span>
              <div>
                <p className="text-2xl font-semibold tracking-tight">
                  {loading ? '—' : value}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-7 xl:grid-cols-[1.1fr_1fr]">
        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-6 py-5">
            <h2 className="font-semibold">Recent conversations</h2>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground"
            >
              <Link href="/chat">
                View all
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
          {loading ? (
            <Loading />
          ) : conversations.length ? (
            <div className="divide-y">
              {conversations.slice(0, 5).map((chat) => (
                <Link
                  key={chat.id}
                  href={`/chat/${chat.id}`}
                  className="group flex items-center gap-4 px-6 py-5 hover:bg-muted/30"
                >
                  <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{chat.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {dateLabel(chat.updatedAt)}
                    </p>
                  </div>
                  <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary" />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Your first insight starts here"
              description="Start a conversation with your documents. Every question opens a new possibility."
              icon={<MessageSquare className="size-6" />}
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href="/chat">
                    New conversation
                    <Plus />
                  </Link>
                </Button>
              }
            />
          )}
        </section>
        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between border-b px-6 py-5">
            <h2 className="font-semibold">Your library</h2>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground"
            >
              <Link href="/documents">
                View all
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
          {loading ? (
            <Loading />
          ) : documents.length ? (
            <div className="divide-y">
              {documents.slice(0, 5).map((doc) => (
                <Link
                  key={doc.id}
                  href="/documents"
                  className="flex items-center gap-3 px-6 py-5 hover:bg-muted/30"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary">
                    <Files className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{doc.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Version {doc.latestVersion?.versionNumber ?? '—'}
                    </p>
                  </div>
                  <StatusBadge status={doc.latestVersion?.status} />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Make room for your ideas"
              description="Upload a PDF to build your private library. Reports, handbooks, research — bring what matters."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUpload(true)}
                >
                  <Upload />
                  Upload your first PDF
                </Button>
              }
            />
          )}
        </section>
      </div>
      {upload && <UploadDialog onClose={() => setUpload(false)} />}
    </>
  );
}
