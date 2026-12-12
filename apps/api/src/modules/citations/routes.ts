import { Router } from 'express';
import {
  createCitationHandler,
  createCitationFileHandler,
} from './handlers.js';
import { validateCitationId } from './validation.js';
import type { CitationService } from './service.js';
export function createCitationRouter(service: CitationService) {
  return Router()
    .get('/:id/file', validateCitationId, createCitationFileHandler(service))
    .get('/:id', validateCitationId, createCitationHandler(service));
}
