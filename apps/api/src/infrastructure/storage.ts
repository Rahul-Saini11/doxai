import {
  S3Client,
  HeadObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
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
  writeTombstone(
    id: string,
    documentId: string,
    deletedAt: Date,
  ): Promise<void>;
}

export function createPrivateStorage(
  config: ApiConfig,
  client = new S3Client({ region: config.AWS_REGION, maxAttempts: 2 }),
): PrivateStorage {
  const bucket = config.AWS_S3_BUCKET;
  return {
    uploadGrant(key, size, expiresAt) {
      const remaining = Math.min(
        config.UPLOAD_GRANT_TTL_SECONDS,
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
          expiresIn: config.DOWNLOAD_GRANT_TTL_SECONDS,
          signingDate: authorizedAt,
        },
      ),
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
