'use client';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 0,
  ) {
    super(code);
  }
}
const errorSchema = z.object({ error: z.object({ code: z.string() }) });
export const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
let generation = 0;
let pendingCsrf: Promise<string> | undefined;
let pendingRefresh: Promise<void> | undefined;
export function invalidateAuth() {
  generation++;
  pendingCsrf = undefined;
}
export function announceSignOut() {
  invalidateAuth();
  window.dispatchEvent(new Event('doxai:session-expired'));
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('doxai-auth');
    channel.postMessage('signed-out');
    channel.close();
  }
}
async function csrfToken() {
  pendingCsrf ??= fetch(API_ORIGIN + '/api/v1/auth/csrf', {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
    .then(async (response) => {
      if (!response.ok)
        throw new ApiError(
          response.status === 429 ? 'RATE_LIMITED' : 'SESSION_UNAVAILABLE',
          response.status,
        );
      return z.object({ csrfToken: z.string() }).parse(await response.json())
        .csrfToken;
    })
    .finally(() => {
      pendingCsrf = undefined;
    });
  return pendingCsrf;
}
async function raw(
  path: string,
  method: string,
  body: unknown,
  signal: AbortSignal,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const csrf = method !== 'GET' ? await csrfToken() : undefined;
    signal.throwIfAborted();
    const response = await fetch(API_ORIGIN + '/api/v1/' + path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
      headers: {
        Accept: 'application/json',
        ...(csrf
          ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }
          : {}),
      },
      ...(method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    const payload: unknown = await response.json().catch(() => null);
    const code =
      errorSchema.safeParse(payload).data?.error.code ?? 'REQUEST_FAILED';
    if (response.status === 403 && code === 'CSRF_REJECTED' && attempt === 0)
      continue;
    return { response, payload, code };
  }
  throw new ApiError('CSRF_REJECTED', 403);
}
async function refresh() {
  pendingRefresh ??= (async () => {
    const version = generation;
    const result = await raw(
      'auth/refresh',
      'POST',
      {},
      AbortSignal.timeout(25000),
    );
    if (version !== generation) throw new ApiError('AUTH_CHANGED');
    if (!result.response.ok)
      throw new ApiError(result.code, result.response.status);
  })().finally(() => {
    pendingRefresh = undefined;
  });
  return pendingRefresh;
}
export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal | undefined;
    timeout?: number;
  } = {},
): Promise<T> {
  const version = generation;
  const method = options.method ?? 'GET';
  const signal = AbortSignal.any([
    ...(options.signal ? [options.signal] : []),
    AbortSignal.timeout(options.timeout ?? 30000),
  ]);
  const protectedRoute = !path.startsWith('auth/') || path === 'auth/me';
  try {
    let result = await raw(path, method, options.body, signal);
    if (
      protectedRoute &&
      result.response.status === 401 &&
      result.code === 'ACCESS_EXPIRED'
    ) {
      await refresh();
      signal.throwIfAborted();
      if (version !== generation) throw new ApiError('AUTH_CHANGED');
      result = await raw(path, method, options.body, signal);
    }
    if (version !== generation) throw new ApiError('AUTH_CHANGED');
    if (!result.response.ok)
      throw new ApiError(result.code, result.response.status);
    const parsed = schema.safeParse(result.payload);
    if (!parsed.success) throw new ApiError('INVALID_RESPONSE');
    return parsed.data;
  } catch (error) {
    if (error instanceof ApiError) {
      if (protectedRoute && error.status === 401 && version === generation) {
        invalidateAuth();
        window.dispatchEvent(new Event('doxai:session-expired'));
      }
      throw error;
    }
    if (options.signal?.aborted) throw new ApiError('REQUEST_CANCELLED');
    throw new ApiError(
      signal.aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_UNAVAILABLE',
    );
  }
}
const messages: Record<string, string> = {
  AUTH_NOT_CONFIGURED:
    'Cognito authentication is not configured yet. Contact your administrator.',
  INVALID_AUTH_REQUEST: 'Check your email, password and verification code.',
  INVALID_CREDENTIALS: 'The email or password is incorrect.',
  EMAIL_NOT_VERIFIED: 'Verify your email before signing in.',
  INVALID_VERIFICATION_CODE:
    'That verification code is incorrect. Please try again.',
  VERIFICATION_CODE_EXPIRED:
    'That verification code has expired. Request a new one.',
  AUTH_POLICY_REJECTED:
    'Cognito rejected these details. Check the password policy and try again.',
  AUTH_CHALLENGE_UNSUPPORTED:
    'This account requires an authentication step that is not supported yet.',
  PASSWORD_RESET_REQUIRED: 'Reset your password before signing in.',
  LOGIN_LIMIT:
    'This account has reached its active login limit. Sign out of another browser or wait for a login to expire.',
  LOGIN_EXPIRED: 'Your login has ended. Please sign in again.',
  ACCESS_EXPIRED: 'Your access has expired. Please sign in again.',
  AUTH_CHANGED: 'Authentication changed in another request. Please try again.',
  AUTH_RECOVERY_IN_PROGRESS:
    'Password recovery needs to finish. Sign in again to verify your current password.',
  LOGOUT_REVOCATION_UNAVAILABLE:
    'Browser cookies were cleared, but server logout could not be confirmed. Please try signing out again.',

  INVALID_QUESTION:
    'Enter a question without control characters and choose up to five ready documents.',
  QUESTION_TOO_LARGE:
    'This question is too long for the workspace limit. Shorten it and try again.',
  UNAUTHORIZED: 'Your session has ended. Sign in to continue.',
  AUTHENTICATION_UNAVAILABLE:
    'Sign-in is temporarily unavailable. Please try again.',
  API_UNAVAILABLE: 'We could not reach your workspace. Please try again.',
  NETWORK_UNAVAILABLE: 'Check your connection and try again.',
  REQUEST_TIMEOUT:
    'This is taking longer than expected. Refresh to check its status before trying again.',
  NOT_FOUND: 'This item is no longer available in your workspace.',
  DOCUMENT_NOT_READY:
    'This document is not ready yet. Wait for processing to finish.',
  SELECTED_DOCUMENT_NOT_READY:
    'A selected document is not ready. Update your selection and try again.',
  SOURCE_CHANGED:
    'A source changed while answering. Start a new question using the current documents.',
  SOURCE_UNAVAILABLE:
    'This source is no longer available. Its document may have changed.',
  RATE_LIMITED: 'Too many requests. Please wait a minute and try again.',
  CHAT_RATE_LIMITED: 'Please wait a minute before asking another question.',
  CHAT_IN_PROGRESS:
    'An answer is already being prepared. Wait for it to finish.',
  TURN_IN_PROGRESS:
    'An answer is already being prepared. Wait for it to finish.',
  CHAT_UNAVAILABLE: 'We could not prepare an answer. Please try again later.',
  CHAT_CAPACITY: 'All answer slots are busy. Please try again shortly.',
  CHAT_BUDGET_EXCEEDED:
    'Your daily answer allowance has been reached. Try again tomorrow.',
  CONVERSATION_LIMIT:
    'Your conversation limit has been reached. Delete an old conversation to start a new one.',
  AI_NOT_CONFIGURED:
    'The answer provider is not configured yet. Contact your workspace administrator.',
  REQUEST_IN_PROGRESS:
    'This answer is still being prepared. Wait a moment, then check again.',
  CONVERSATION_BUSY:
    'This conversation already has a question in progress. Wait for it to finish.',
  CHAT_BUSY: 'All answer slots are busy. Please try again shortly.',
  CHAT_DAILY_LIMIT:
    'Your daily answer allowance has been reached. Try again tomorrow.',
  CONVERSATION_FULL:
    'This conversation has reached its limit. Start a new conversation.',
  INGESTION_LIMIT:
    'Your document processing allowance has been reached. Try again later.',
  INGESTION_BACKLOG_FULL: 'The document queue is full. Please try again later.',
  GENERATION_VALIDATION_FAILED:
    'The generated answer failed citation checks. Please try again.',
  AI_UNAVAILABLE: 'The answer provider is unavailable. Please try again later.',
  INVALID_PDF: 'Choose a PDF between 1 byte and 25 MB.',
  S3_UPLOAD_FAILED:
    'The PDF could not be transferred. Check your connection and try again.',
  STORAGE_UNAVAILABLE:
    'File storage is temporarily unavailable. Please try again.',
  REQUEST_CANCELLED:
    'Request cancelled. Refresh to check whether it was accepted.',
};
export function errorMessage(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  return (
    messages[code] ?? 'Something went wrong. Refresh the page and try again.'
  );
}
