import type { RequestHandler } from 'express';
import { authenticatedUser } from '../auth/middleware.js';
import type { DocumentService } from './service.js';

export function createDocumentHandlers(documents: DocumentService) {
  const list: RequestHandler = async (_req, res) => {
    res.json({ documents: await documents.list(authenticatedUser(res).id) });
  };
  const get: RequestHandler = async (req, res) => {
    res.json({
      document: await documents.get(
        authenticatedUser(res).id,
        String(req.params.id),
      ),
    });
  };
  const file: RequestHandler = async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.json(
      await documents.file(authenticatedUser(res).id, String(req.params.id)),
    );
  };
  return { list, get, file };
}
