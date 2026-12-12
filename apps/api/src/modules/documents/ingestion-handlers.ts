import type { RequestHandler } from 'express';
import { authenticatedUser } from '../auth/middleware.js';
import type { DocumentIngestionService } from './ingestion-service.js';
import type { UploadInput } from './validation.js';

export function createIngestionHandlers(ingestion: DocumentIngestionService) {
  const reserve: RequestHandler = async (_req, res) => {
    res
      .status(201)
      .json(
        await ingestion.reserve(
          authenticatedUser(res).id,
          res.locals.uploadInput as UploadInput,
        ),
      );
  };
  const complete: RequestHandler = async (req, res) => {
    res
      .status(202)
      .json(
        await ingestion.complete(
          authenticatedUser(res).id,
          String(req.params.uploadId),
        ),
      );
  };
  const uploadStatus: RequestHandler = async (req, res) => {
    res.json({
      upload: await ingestion.uploadStatus(
        authenticatedUser(res).id,
        String(req.params.uploadId),
      ),
    });
  };
  const status: RequestHandler = async (req, res) => {
    res.json({
      document: await ingestion.status(
        authenticatedUser(res).id,
        String(req.params.id),
      ),
    });
  };
  const versions: RequestHandler = async (req, res) => {
    res.json({
      versions: await ingestion.versions(
        authenticatedUser(res).id,
        String(req.params.id),
      ),
    });
  };
  const retry: RequestHandler = async (req, res) => {
    res
      .status(202)
      .json(
        await ingestion.retry(authenticatedUser(res).id, String(req.params.id)),
      );
  };
  return { reserve, complete, uploadStatus, status, versions, retry };
}
