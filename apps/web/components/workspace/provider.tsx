'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { z } from 'zod';
import { api, invalidateAuth } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import {
  conversationSchema,
  documentSchema,
  sessionSchema,
  type Conversation,
  type Document,
  type Session,
} from '@/lib/api/schemas';

type WorkspaceState = {
  session: Session | null;
  checking: boolean;
  documents: Document[];
  conversations: Conversation[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};
const Context = createContext<WorkspaceState | null>(null);
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const active = useRef(true);
  const inFlight = useRef<Promise<void> | null>(null);
  const clear = useCallback(() => {
    sessionRef.current = null;
    setSession(null);
    setDocuments([]);
    setConversations([]);
    setLoading(false);
  }, []);
  const refresh = useCallback(() => {
    if (!sessionRef.current) return Promise.resolve();
    if (inFlight.current) return inFlight.current;
    const identity = sessionRef.current;
    inFlight.current = Promise.all([
      api('documents', z.object({ documents: z.array(documentSchema) })),
      api(
        'conversations',
        z.object({ conversations: z.array(conversationSchema) }),
      ),
    ])
      .then(([docs, chats]) => {
        if (active.current && sessionRef.current === identity) {
          setDocuments(docs.documents);
          setConversations(chats.conversations);
          setError(null);
        }
      })
      .catch((failure: unknown) => {
        if (active.current && sessionRef.current)
          setError(errorMessage(failure));
      })
      .finally(() => {
        if (active.current) setLoading(false);
        inFlight.current = null;
      });
    return inFlight.current;
  }, []);
  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    const check = async () => {
      try {
        const data = await api('auth/me', sessionSchema, {
          signal: controller.signal,
        });
        const parsed = sessionSchema.safeParse(data);
        if (!active.current) return;
        if (
          parsed.success &&
          new Date(parsed.data.expires).getTime() > Date.now()
        ) {
          sessionRef.current = parsed.data;
          setSession(parsed.data);
          await refresh();
        } else clear();
      } catch {
        if (!controller.signal.aborted) {
          clear();
          setError('We could not verify your session. Please sign in again.');
        }
      } finally {
        if (active.current) setChecking(false);
      }
    };
    void check();
    const expired = () => clear();
    const focus = () => {
      void check();
    };
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('doxai-auth')
        : null;
    if (channel)
      channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data === 'signed-out') {
          invalidateAuth();
          clear();
        }
      };
    window.addEventListener('doxai:session-expired', expired);
    window.addEventListener('focus', focus);
    return () => {
      active.current = false;
      controller.abort();
      channel?.close();
      window.removeEventListener('doxai:session-expired', expired);
      window.removeEventListener('focus', focus);
    };
  }, [clear, refresh]);
  const processing = documents.some((doc) =>
    ['PENDING', 'PROCESSING'].includes(doc.latestVersion?.status ?? ''),
  );
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') void refresh();
      },
      processing ? 5000 : 30000,
    );
    return () => clearInterval(timer);
  }, [processing, refresh]);
  return (
    <Context.Provider
      value={{
        session,
        checking,
        documents,
        conversations,
        loading,
        error,
        refresh,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error('Workspace context is missing');
  return value;
}
