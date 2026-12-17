'use client';

import { z } from 'zod';
import { api } from '../api/client';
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

// PDF bytes go only to S3. Same-origin API calls contain bounded JSON metadata.
export async function uploadDocument(
  file: File,
  options: {
    documentId?: string | undefined;
    idempotencyKey?: string | undefined;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
    onIntent?: (uploadId: string) => void;
  } = {},
) {
  if (file.size < 1 || file.size > 25000000 || file.type !== 'application/pdf')
    throw new Error('INVALID_PDF');
  options.onStage?.('Checking PDF…');
  const bytes = await file.arrayBuffer();
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  const post = (path: string, body: unknown) =>
    api(path, z.unknown(), { method: 'POST', body, signal: options.signal });
  if (options.documentId && !z.uuid().safeParse(options.documentId).success)
    throw new Error('INVALID_DOCUMENT');
  options.onStage?.('Preparing secure upload…');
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
  options.onIntent?.(grant.uploadId);
  options.onStage?.('Uploading PDF…');
  const form = new FormData();
  for (const [key, value] of Object.entries(grant.fields))
    form.append(key, value);
  form.append('file', file);
  const uploaded = await fetch(grant.url, {
    method: 'POST',
    body: form,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.any([
      ...(options.signal ? [options.signal] : []),
      AbortSignal.timeout(60000),
    ]),
  });
  if (!uploaded.ok) throw new Error('S3_UPLOAD_FAILED');
  options.onStage?.('Confirming upload…');
  return acceptedSchema.parse(
    await post(`uploads/${grant.uploadId}/complete`, {}),
  );
}
