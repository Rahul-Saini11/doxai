import type { RequestHandler } from 'express';
import { authenticatedUser } from '../auth/middleware.js';
import type { CitationService } from './service.js';
export function createCitationHandler(
  service: CitationService,
): RequestHandler {
  return async (req, res) => {
    res.json({
      citation: await service.get(
        authenticatedUser(res).id,
        String(req.params.id),
      ),
    });
  };
}
export function createCitationFileHandler(
  service: CitationService,
): RequestHandler {
  return async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.json(
      await service.file(authenticatedUser(res).id, String(req.params.id)),
    );
  };
}
