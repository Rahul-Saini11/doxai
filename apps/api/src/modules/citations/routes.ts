import { Router } from 'express';
import { createCitationHandler } from './handlers.js';
import { validateCitationId } from './validation.js';
import type { CitationService } from './service.js';
export function createCitationRouter(service: CitationService) {
  return Router().get(
    '/:id',
    validateCitationId,
    createCitationHandler(service),
  );
}
