'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Notice } from '@/components/workspace/common';
import { Brand } from '@/components/workspace/shell';
import { api, invalidateAuth, announceSignOut } from '@/lib/api/client';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { sessionSchema } from '@/lib/api/schemas';
type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';
const labels: Record<
  Mode,
  { title: string; description: string; action: string }
> = {
  login: {
    title: 'Welcome back.',
    description: 'Sign in to your private document workspace.',
    action: 'Sign in',
  },
  register: {
    title: 'Make room for clarity.',
    description: 'Create your account to start exploring your documents.',
    action: 'Create account',
  },
  verify: {
    title: 'Check your inbox.',
    description: 'Enter the verification code sent to your email.',
    action: 'Verify email',
  },
  forgot: {
    title: 'Let’s get you back in.',
    description: 'Request an email code to reset your password.',
    action: 'Send recovery code',
  },
  reset: {
    title: 'A fresh start.',
    description: 'Use your email code to choose a new password.',
    action: 'Reset password',
  },
};
export function AuthForm({
  providerWarning = false,
  serverWarning = false,
}: {
  providerWarning?: boolean;
  serverWarning?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    serverWarning
      ? 'Browser cookies were cleared, but server revocation could not be confirmed. Previously issued credentials may remain valid until expiry.'
      : providerWarning
        ? 'You are signed out locally. Provider revocation could not be confirmed; previously issued credentials may remain usable until expiry.'
        : null,
  );
  const passwordRequired = ['login', 'register', 'reset'].includes(mode);
  function change(value: Mode) {
    setMode(value);
    setError(null);
    setNotice(null);
    setPassword('');
    setCode('');
  }
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const pass = password;
    setPassword('');
    try {
      const address = email.trim().toLowerCase();
      if (mode === 'login') {
        invalidateAuth();
        await api('auth/login', sessionSchema, {
          method: 'POST',
          body: { email: address, password: pass },
        });
        router.replace('/dashboard');
        return;
      }
      const path =
        mode === 'register'
          ? 'register'
          : mode === 'verify'
            ? 'verify-email'
            : mode === 'forgot'
              ? 'forgot-password'
              : 'reset-password';
      await api('auth/' + path, z.object({ status: z.string() }), {
        method: 'POST',
        body: {
          email: address,
          ...(mode === 'register' ? { name: name.trim(), password: pass } : {}),
          ...(['verify', 'reset'].includes(mode) ? { code } : {}),
          ...(mode === 'reset' ? { password: pass } : {}),
        },
      });
      if (mode === 'register') {
        setMode('verify');
        setNotice(
          'If this account can be registered, a verification code will arrive by email.',
        );
      } else if (mode === 'verify') {
        setMode('login');
        setNotice('Email verified. You can now sign in.');
        setCode('');
      } else if (mode === 'forgot') {
        setMode('reset');
        setNotice(
          'If this account supports recovery, a code will arrive by email.',
        );
      } else {
        announceSignOut();
        setMode('login');
        setNotice('Password reset. Sign in with your new password.');
        setCode('');
      }
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.code === 'EMAIL_NOT_VERIFIED')
        setMode('verify');
      if (e instanceof ApiError && e.code === 'PASSWORD_RESET_REQUIRED')
        setMode('forgot');
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    setBusy(true);
    setError(null);
    try {
      await api('auth/resend-verification', z.object({ status: z.string() }), {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      });
      setNotice(
        'If verification is available, a new code will arrive by email.',
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-7">
        <Brand />
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeft />
            Back to home
          </Link>
        </Button>
      </header>
      <main className="mx-auto grid max-w-6xl items-center gap-12 px-6 pb-16 pt-8 lg:min-h-[75svh] lg:grid-cols-2">
        <section className="hidden lg:block">
          <p className="eyebrow mb-5">Your knowledge. Your space.</p>
          <h1 className="text-5xl font-semibold leading-tight tracking-tight">
            A clearer view
            <br />
            starts with you.
          </h1>
          <p className="mt-6 max-w-sm text-base leading-8 text-muted-foreground">
            Bring your documents, follow your curiosity, and find the sources
            behind every insight.
          </p>
          <p className="mt-8 flex items-center gap-2 text-xs text-primary">
            <ShieldCheck className="size-4" />
            Private to your account
          </p>
        </section>
        <Card className="mx-auto w-full max-w-md shadow-sm">
          <CardHeader className="px-7">
            <CardTitle className="text-2xl tracking-tight">
              {labels[mode].title}
            </CardTitle>
            <p className="text-sm leading-6 text-muted-foreground">
              {labels[mode].description}
            </p>
          </CardHeader>
          <CardContent className="space-y-5 px-7">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className="space-y-4"
            >
              {mode === 'register' && (
                <div className="space-y-2">
                  <label htmlFor="name" className="text-xs font-medium">
                    Your name
                  </label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    required
                    maxLength={200}
                    disabled={busy}
                  />
                </div>
              )}
              <div className="space-y-2">
                <label htmlFor="email" className="text-xs font-medium">
                  Email address
                </label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  required
                  maxLength={254}
                  placeholder="you@example.com"
                  disabled={busy}
                />
              </div>
              {['verify', 'reset'].includes(mode) && (
                <div className="space-y-2">
                  <label htmlFor="code" className="text-xs font-medium">
                    Email code
                  </label>
                  <Input
                    id="code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9]{6,8}"
                    required
                    maxLength={8}
                    disabled={busy}
                  />
                </div>
              )}
              {passwordRequired && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="password" className="text-xs font-medium">
                      {mode === 'reset' ? 'New password' : 'Password'}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => change('forgot')}
                        className="text-xs text-primary hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={
                      mode === 'login' ? 'current-password' : 'new-password'
                    }
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    maxLength={256}
                    disabled={busy}
                  />
                  {mode !== 'login' && (
                    <p className="text-[11px] leading-5 text-muted-foreground">
                      Use at least 8 characters and meet your workspace’s
                      Cognito password requirements.
                    </p>
                  )}
                </div>
              )}
              {error && <Notice>{error}</Notice>}
              {notice && (
                <p
                  role="status"
                  className="rounded-lg border border-primary/15 bg-primary/5 p-3 text-xs leading-6 text-primary"
                >
                  {notice}
                </p>
              )}
              <Button type="submit" className="h-11 w-full" disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" /> : null}
                {labels[mode].action}
                <ArrowRight className="ml-auto" />
              </Button>
            </form>
            {mode === 'verify' && (
              <Button
                variant="outline"
                className="w-full"
                disabled={busy || !email}
                onClick={() => {
                  void resend();
                }}
              >
                Resend verification code
              </Button>
            )}
            <div className="border-t pt-5 text-center text-xs text-muted-foreground">
              {mode === 'login' ? (
                <>
                  New to DoxAI?{' '}
                  <button
                    disabled={busy}
                    onClick={() => change('register')}
                    className="font-medium text-primary hover:underline"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <button
                  disabled={busy}
                  onClick={() => change('login')}
                  className="font-medium text-primary hover:underline"
                >
                  Back to sign in
                </button>
              )}
            </div>
            <p className="text-center text-[10px] leading-5 text-muted-foreground">
              Authentication is managed by AWS Cognito. Credentials are sent
              securely through our API; provider tokens are never exposed to
              browser JavaScript.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
