import { Router } from 'express';
import type { DocumentService } from './service.js';
import { createDocumentHandlers } from './handlers.js';
import { validateDocumentId } from './validation.js';

export function createDocumentRouter(documents: DocumentService) {
  const handlers = createDocumentHandlers(documents);
  return Router()
    .get('/', handlers.list)
    .get('/:id', validateDocumentId, handlers.get)
    .get('/:id/file', validateDocumentId, handlers.file);
}
