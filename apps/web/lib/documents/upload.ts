'use client';

import { z } from 'zod';
const grantSchema = z.object({
  uploadId: z.uuid(),
  url: z.url().refine((v) => new URL(v).protocol === 'https:'),
  fields: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});
const acceptedSchema = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  status: z.literal('ACCEPTED'),
});

// Coalesce first-time token issuance across concurrent uploads in this tab.
let pendingCsrf: Promise<string> | undefined;
function csrfToken() {
  if (!pendingCsrf) {
    pendingCsrf = fetch('/api/csrf', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('SESSION_UNAVAILABLE');
        return z.object({ csrfToken: z.string() }).parse(await response.json())
          .csrfToken;
      })
      .finally(() => {
        pendingCsrf = undefined;
      });
  }
  return pendingCsrf;
}

// PDF bytes go only to S3. Same-origin BFF calls contain bounded JSON metadata.
export async function uploadDocument(
  file: File,
  options: {
    documentId?: string;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {},
) {
  if (file.size < 1 || file.size > 25000000 || file.type !== 'application/pdf')
    throw new Error('INVALID_PDF');
  const bytes = await file.arrayBuffer();
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  const post = async (path: string, body: unknown) => {
    // Re-read before each mutation; retry only CSRF rejection, which happens before mutation.
    for (let attempt = 0; attempt < 2; attempt++) {
      options.signal?.throwIfAborted();
      const token = await csrfToken();
      options.signal?.throwIfAborted();
      const response = await fetch('/api/backend/' + path, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': token },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          ...(options.signal ? [options.signal] : []),
          AbortSignal.timeout(25000),
        ]),
      });
      if (response.ok) return response.json() as Promise<unknown>;
      const failure: unknown = await response.json().catch(() => null);
      if (
        attempt === 0 &&
        response.status === 403 &&
        z
          .object({ error: z.object({ code: z.literal('CSRF_REJECTED') }) })
          .safeParse(failure).success
      )
        continue;
      throw new Error('UPLOAD_REQUEST_FAILED');
    }
    throw new Error('UPLOAD_REQUEST_FAILED');
  };
  if (options.documentId && !z.uuid().safeParse(options.documentId).success)
    throw new Error('INVALID_DOCUMENT');
  const grant = grantSchema.parse(
    await post(
      options.documentId
        ? `documents/${options.documentId}/versions`
        : 'documents',
      {
        name: file.name,
        size: file.size,
        contentType: 'application/pdf',
        sha256,
        idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      },
    ),
  );
  const form = new FormData();
  for (const [key, value] of Object.entries(grant.fields))
    form.append(key, value);
  form.append('file', file);
  const uploaded = await fetch(grant.url, {
    method: 'POST',
    body: form,
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.any([
      ...(options.signal ? [options.signal] : []),
      AbortSignal.timeout(60000),
    ]),
  });
  if (!uploaded.ok) throw new Error('S3_UPLOAD_FAILED');
  return acceptedSchema.parse(
    await post(`uploads/${grant.uploadId}/complete`, {}),
  );
}
