'use client';
import { z } from 'zod';

import { ApiError } from './errors';

const errorSchema = z.object({ error: z.object({ code: z.string() }) });
const API_PREFIX = '/api/v1';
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
  pendingCsrf ??= fetch(API_PREFIX + '/auth/csrf', {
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
    const response = await fetch(API_PREFIX + '/' + path, {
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
