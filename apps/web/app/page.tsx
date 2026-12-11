import { ArrowRight, FileText, Quote, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-7 sm:px-10">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <FileText aria-hidden="true" className="size-5" />
          </div>
          <span className="text-xl font-semibold tracking-tight">DoxAI</span>
        </div>
        <Badge
          variant="outline"
          className="gap-1.5 bg-card px-3 py-1.5 font-normal"
        >
          <ShieldCheck aria-hidden="true" />
          Your private workspace
        </Badge>
      </header>

      <main className="mx-auto grid min-h-[calc(100svh-108px)] max-w-6xl items-center gap-12 px-6 pb-16 pt-10 sm:px-10 lg:grid-cols-[1.1fr_1fr] lg:gap-20 lg:py-20">
        <section aria-labelledby="welcome-heading" className="max-w-xl">
          <p className="mb-6 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            Chat with your documents
          </p>
          <h1
            id="welcome-heading"
            className="text-5xl font-semibold leading-[1.12] tracking-tight sm:text-6xl"
          >
            Your documents.
            <br />
            <span className="text-primary">Clearer answers.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-8 text-muted-foreground">
            A private place to explore your PDFs and find answers with sources
            you can check.
          </p>
          <div className="mt-10 flex flex-col gap-4 text-sm text-muted-foreground sm:flex-row sm:gap-7">
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="size-4 text-primary" />
              A workspace of your own
            </span>
            <span className="flex items-center gap-2">
              <Quote aria-hidden="true" className="size-4 text-primary" />
              Sources behind the answers
            </span>
          </div>
        </section>

        <Card className="w-full max-w-md justify-self-center border-border/80 py-8 shadow-lg shadow-black/[0.025] lg:justify-self-end">
          <CardHeader className="gap-3 px-8">
            <div className="mb-3 flex size-12 items-center justify-center rounded-xl border bg-muted/50">
              <FileText aria-hidden="true" className="size-6 text-primary" />
            </div>
            <CardTitle>
              <h2 className="text-2xl tracking-tight">Welcome to DoxAI</h2>
            </CardTitle>
            <CardDescription className="text-base leading-7">
              Sign in or create an account to get started.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 px-8">
            <Button asChild size="lg" className="h-12 w-full rounded-lg">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Authentication requires full-page navigation. */}
              <a href="/api/auth/signin">
                Sign in or register{' '}
                <ArrowRight aria-hidden="true" className="ml-auto" />
              </a>
            </Button>
            <p className="text-center text-xs leading-5 text-muted-foreground">
              Secure sign-in powered by Amazon Cognito.
            </p>
          </CardContent>
          <CardFooter className="mx-8 flex-col items-start gap-4 border-t px-0 pt-6">
            <p className="text-sm leading-6 text-muted-foreground">
              Document uploads and chat are coming soon.
            </p>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="-ml-2 text-muted-foreground"
            >
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Authentication requires full-page navigation. */}
              <a href="/api/auth/signout">Sign out of this browser</a>
            </Button>
          </CardFooter>
        </Card>
      </main>
    </div>
  );
}
