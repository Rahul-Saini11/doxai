'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { ArrowRight, LoaderCircle, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sessionSchema } from '@/lib/api/schemas';
import { api, announceSignOut, invalidateAuth } from '@/lib/api/client';
import { errorMessage, ApiError } from '@/lib/api/errors';
export function SignInButton({ secondary = false }: { secondary?: boolean }) {
  return (
    <Button
      asChild
      variant={secondary ? 'outline' : 'default'}
      size="lg"
      className="h-12 rounded-xl px-6"
    >
      <Link href="/auth">
        {secondary ? 'Sign in' : 'Open your workspace'}
        {!secondary && <ArrowRight />}
      </Link>
    </Button>
  );
}
export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  async function logout() {
    setBusy(true);
    setError(null);
    invalidateAuth();
    try {
      const result = await api(
        'auth/logout',
        z.object({ signedOut: z.boolean(), providerRevocation: z.string() }),
        { method: 'POST' },
      );
      announceSignOut();
      router.replace(
        result.providerRevocation === 'unavailable'
          ? '/auth?logout=provider-unavailable'
          : '/auth',
      );
    } catch (e) {
      if (e instanceof ApiError && e.code === 'LOGOUT_REVOCATION_UNAVAILABLE') {
        announceSignOut();
        router.replace('/auth?logout=server-unavailable');
      } else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-white/50 hover:bg-white/10 hover:text-white"
        aria-label="Sign out"
        disabled={busy}
        onClick={() => {
          void logout();
        }}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : <LogOut />}
      </Button>
      {error && (
        <p
          role="alert"
          className="absolute bottom-10 right-0 z-50 w-56 rounded-lg border bg-card p-3 text-xs text-foreground shadow"
        >
          {error}
        </p>
      )}
    </div>
  );
}
export function SessionRedirect() {
  const router = useRouter();
  useEffect(() => {
    const controller = new AbortController();
    void api('auth/me', sessionSchema, { signal: controller.signal })
      .then(() => {
        if (!controller.signal.aborted) router.replace('/dashboard');
      })
      .catch(() => {});
    return () => controller.abort();
  }, [router]);
  return null;
}
