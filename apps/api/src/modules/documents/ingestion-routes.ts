import { Router } from 'express';
import type { DocumentIngestionService } from './ingestion-service.js';
import { createIngestionHandlers } from './ingestion-handlers.js';
import {
  validateDocumentId,
  validateUploadId,
  validateUploadBody,
  validateEmptyBody,
} from './validation.js';

export function createIngestionRouter(
  ingestion: DocumentIngestionService,
  maxSize: number,
) {
  const handlers = createIngestionHandlers(ingestion);
  return Router()
    .post('/documents', validateUploadBody(maxSize), handlers.reserve)
    .post(
      '/documents/:id/versions',
      validateDocumentId,
      validateUploadBody(maxSize, true),
      handlers.reserve,
    )
    .get('/documents/:id/status', validateDocumentId, handlers.status)
    .get('/documents/:id/versions', validateDocumentId, handlers.versions)
    .post(
      '/documents/:id/retry',
      validateDocumentId,
      validateEmptyBody,
      handlers.retry,
    )
    .get('/uploads/:uploadId', validateUploadId, handlers.uploadStatus)
    .post(
      '/uploads/:uploadId/complete',
      validateUploadId,
      validateEmptyBody,
      handlers.complete,
    );
}
