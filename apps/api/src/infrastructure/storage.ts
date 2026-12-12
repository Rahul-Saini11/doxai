import { Readable } from 'node:stream';
import {
  S3Client,
  HeadObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  ListObjectVersionsCommand,
  DeleteObjectsCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ApiConfig } from '../config/env.js';

export interface FrozenSource {
  etag: string;
  versionId: string | null;
  size: number;
  contentType: string;
}
export interface PrivateStorage {
  uploadGrant(
    key: string,
    size: number,
    expiresAt: Date,
  ): Promise<{ url: string; fields: Record<string, string> }>;
  head(key: string): Promise<FrozenSource>;
  freeze(
    staging: string,
    canonical: string,
    source: FrozenSource,
  ): Promise<string | null>;
  downloadGrant(
    key: string,
    versionId: string | null,
    authorizedAt: Date,
  ): Promise<string>;
  read(
    key: string,
    versionId: string | null,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Buffer>;
  cleanup(key: string, keepVersionId?: string): Promise<void>;
  writeTombstone(
    id: string,
    documentId: string,
    deletedAt: Date,
  ): Promise<void>;
}

export function createPrivateStorage(
  config: Pick<ApiConfig, 'AWS_REGION' | 'AWS_S3_BUCKET'> &
    Partial<
      Pick<ApiConfig, 'UPLOAD_GRANT_TTL_SECONDS' | 'DOWNLOAD_GRANT_TTL_SECONDS'>
    >,
  client = new S3Client({ region: config.AWS_REGION, maxAttempts: 2 }),
): PrivateStorage {
  const bucket = config.AWS_S3_BUCKET;
  return {
    uploadGrant(key, size, expiresAt) {
      const remaining = Math.min(
        config.UPLOAD_GRANT_TTL_SECONDS ?? 300,
        Math.floor((expiresAt.getTime() - Date.now()) / 1000),
      );
      if (remaining < 1)
        return Promise.reject(new Error('Upload grant expired'));
      return createPresignedPost(client, {
        Bucket: bucket,
        Key: key,
        Expires: remaining,
        Fields: {
          'Content-Type': 'application/pdf',
          'x-amz-server-side-encryption': 'AES256',
        },
        Conditions: [
          ['eq', '$key', key],
          ['eq', '$Content-Type', 'application/pdf'],
          ['content-length-range', size, size],
        ],
      });
    },
    async head(key) {
      const result = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(3000) },
      );
      if (!result.ETag || !result.ContentLength || !result.ContentType)
        throw new Error('Invalid storage object');
      return {
        etag: result.ETag,
        versionId: result.VersionId ?? null,
        size: result.ContentLength,
        contentType: result.ContentType,
      };
    },
    async freeze(staging, canonical, source) {
      const copySource = `${bucket}/${staging.split('/').map(encodeURIComponent).join('/')}${source.versionId ? `?versionId=${encodeURIComponent(source.versionId)}` : ''}`;
      const result = await client.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: canonical,
          CopySource: copySource,
          CopySourceIfMatch: source.etag,
          MetadataDirective: 'REPLACE',
          ContentType: 'application/pdf',
          CacheControl: 'private, no-store',
          ContentDisposition: 'attachment',
          ServerSideEncryption: 'AES256',
        }),
        { abortSignal: AbortSignal.timeout(10000) },
      );
      return result.VersionId ?? null;
    },
    downloadGrant: (key, versionId, authorizedAt) =>
      getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ...(versionId ? { VersionId: versionId } : {}),
          ResponseCacheControl: 'private, no-store',
          ResponseContentType: 'application/pdf',
          ResponseContentDisposition: 'attachment',
        }),
        {
          expiresIn: config.DOWNLOAD_GRANT_TTL_SECONDS ?? 60,
          signingDate: authorizedAt,
        },
      ),
    async read(key, versionId, maxBytes, signal) {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ...(versionId ? { VersionId: versionId } : {}),
        }),
        { abortSignal: signal },
      );
      const body = response.Body;
      if (
        !(body instanceof Readable) ||
        !response.ContentLength ||
        response.ContentLength > maxBytes
      ) {
        if (body instanceof Readable) body.destroy();
        throw new Error('INVALID_FILE_SIZE');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      try {
        for await (const chunk of body) {
          signal.throwIfAborted();
          const bytes = Buffer.from(chunk as Uint8Array);
          size += bytes.length;
          if (size > maxBytes) throw new Error('INVALID_FILE_SIZE');
          chunks.push(bytes);
        }
        return Buffer.concat(chunks);
      } finally {
        body.destroy();
      }
    },
    async cleanup(key, keepVersionId) {
      // Exact server-owned keys only. Never sweep the deletion journal or an arbitrary prefix.
      if (!/^(staging|documents)\/[0-9a-f-]+\/[0-9a-f-]+\.pdf$/.test(key))
        throw new Error('INVALID_STORAGE_KEY');
      let keyMarker: string | undefined;
      let versionMarker: string | undefined;
      let found = false;
      for (let page = 0; page < 10; page++) {
        const response = await client.send(
          new ListObjectVersionsCommand({
            Bucket: bucket,
            Prefix: key,
            MaxKeys: 500,
            ...(keyMarker ? { KeyMarker: keyMarker } : {}),
            ...(versionMarker ? { VersionIdMarker: versionMarker } : {}),
          }),
          { abortSignal: AbortSignal.timeout(5000) },
        );
        const objects = [
          ...(response.Versions ?? []),
          ...(response.DeleteMarkers ?? []),
        ]
          .filter(
            (o) =>
              o.Key === key && o.VersionId && o.VersionId !== keepVersionId,
          )
          .map((o) => ({ Key: key, VersionId: o.VersionId! }));
        if (objects.length) {
          found = true;
          const result = await client.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: { Objects: objects, Quiet: true },
            }),
            { abortSignal: AbortSignal.timeout(5000) },
          );
          if (result.Errors?.length)
            throw new Error('STORAGE_CLEANUP_UNAVAILABLE');
        }
        if (!response.IsTruncated) {
          if (!found && !keepVersionId)
            await client.send(
              new DeleteObjectCommand({ Bucket: bucket, Key: key }),
              { abortSignal: AbortSignal.timeout(5000) },
            );
          return;
        }
        keyMarker = response.NextKeyMarker;
        versionMarker = response.NextVersionIdMarker;
      }
      throw new Error('STORAGE_CLEANUP_INCOMPLETE');
    },
    async writeTombstone(id, documentId, deletedAt) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `deletion-journal/${id}.json`,
          Body: JSON.stringify({
            id,
            documentId,
            deletedAt: deletedAt.toISOString(),
          }),
          ContentType: 'application/json',
          ServerSideEncryption: 'AES256',
        }),
        { abortSignal: AbortSignal.timeout(3000) },
      );
    },
  };
}
