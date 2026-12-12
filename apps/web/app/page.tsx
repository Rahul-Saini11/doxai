import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  FileText,
  Files,
  LockKeyhole,
  Quote,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Brand } from '@/components/workspace/shell';
import {
  SessionRedirect,
  SignInButton,
} from '@/components/workspace/auth-actions';
export default function Home() {
  return (
    <div className="min-h-svh overflow-hidden bg-background">
      <SessionRedirect />
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-7 sm:px-10">
        <Brand />
        <div className="flex items-center gap-6">
          <span className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
            <ShieldCheck className="size-4 text-primary" />
            Your own private workspace
          </span>
          <SignInButton secondary />
        </div>
      </header>
      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-14 px-6 pb-20 pt-12 sm:px-10 lg:min-h-[640px] lg:grid-cols-[1.05fr_1fr] lg:gap-20 lg:py-20">
          <div>
            <p className="eyebrow mb-6 flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-primary" />
              Document intelligence, made personal
            </p>
            <h1 className="max-w-xl text-[clamp(2.8rem,5.3vw,4.6rem)] font-semibold leading-[1.08] tracking-[-0.055em]">
              Good questions.
              <br />
              Clear answers.
              <br />
              <span className="text-primary">Your documents.</span>
            </h1>
            <p className="mb-8 mt-7 max-w-md text-base leading-8 text-muted-foreground">
              Turn the PDFs you collect into knowledge you can use. Explore
              ideas, connect details, and find answers with sources you can
              check.
            </p>
            <SignInButton />
            <p className="mt-4 text-xs text-muted-foreground">
              New here? Create an account in your private workspace.
            </p>
            <div className="mt-9 flex flex-wrap gap-5 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Check className="size-3.5 text-primary" />
                Private document library
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="size-3.5 text-primary" />
                Answers with citations
              </span>
            </div>
          </div>
          <div className="relative py-5" aria-hidden="true">
            <div className="absolute -left-10 -top-8 size-80 rounded-full bg-primary/[0.035]" />
            <div className="relative rounded-2xl border bg-card p-5 shadow-xl shadow-primary/[0.035] sm:p-7">
              <div className="mb-7 flex items-center justify-between border-b pb-5">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <Sparkles className="size-3.5" />
                  </span>
                  A little clarity
                </span>
                <span className="rounded-full bg-primary/5 px-2.5 py-1 text-[10px] font-medium text-primary">
                  Connected to your sources
                </span>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-background text-[9px] font-medium">
                  YOU
                </span>
                <div className="rounded-xl rounded-tl-none bg-muted/60 px-4 py-3 text-sm">
                  Where should I start?
                </div>
              </div>
              <div className="mb-6 mt-6 flex gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Sparkles className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold">
                    Start with what matters to you.
                  </p>
                  <p className="mt-3 text-sm leading-7 text-muted-foreground">
                    A report you need to understand. Research you want to
                    connect. A detail you don’t want to miss.
                  </p>
                  <div className="mt-4 inline-flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-[11px] text-primary">
                    <FileText className="size-3.5" />
                    Your document
                    <span className="ml-3 text-muted-foreground">p. 1</span>
                    <ArrowUpRight className="size-3" />
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl border px-4 py-3 text-xs text-muted-foreground">
                <span>Follow your next question…</span>
                <span className="rounded-md bg-primary p-1.5 text-white">
                  <ArrowUpRight className="size-3" />
                </span>
              </div>
            </div>
            <div className="absolute -bottom-3 -left-5 flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg shadow-black/[0.025] sm:-left-8">
              <span className="flex size-9 items-center justify-center rounded-full bg-accent text-primary">
                <Quote className="size-4" />
              </span>
              <div>
                <p className="text-xs font-medium">
                  Trust starts at the source.
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Go from answer to cited page.
                </p>
              </div>
            </div>
          </div>
        </section>
        <section className="border-y bg-card/50">
          <div className="mx-auto grid max-w-7xl gap-8 px-6 py-12 sm:px-10 md:grid-cols-3">
            {[
              {
                icon: Files,
                title: 'Bring your knowledge',
                text: 'Keep reports, research, and handbooks together in a private PDF library.',
              },
              {
                icon: Sparkles,
                title: 'Find the connections',
                text: 'Ask across one document or several. Follow up without losing the thread.',
              },
              {
                icon: Quote,
                title: 'Follow the evidence',
                text: 'Explore cited passages and open the exact page behind an answer.',
              },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4">
                <Icon className="mt-1 size-5 shrink-0 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold">{title}</h2>
                  <p className="mt-2 text-xs leading-6 text-muted-foreground">
                    {text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-6 py-10 text-xs leading-6 text-muted-foreground sm:flex-row sm:px-10">
          <p className="flex items-start gap-2">
            <LockKeyhole className="mt-1 size-3.5 shrink-0" />
            <span>
              Private to your account. Relevant document excerpts are processed
              <br className="hidden sm:block" />
              by our AI provider. Always check sources for important decisions.
            </span>
          </p>
          <p className="flex items-center gap-2 text-primary">
            A clearer view starts here.
            <ArrowDownRight className="size-4" />
          </p>
        </section>
      </main>
      <footer className="mx-auto flex max-w-7xl justify-between border-t px-6 py-6 text-[10px] text-muted-foreground sm:px-10">
        <span>DoxAI · Chat with your documents</span>
        <span>Built for thoughtful work.</span>
      </footer>
    </div>
  );
}
