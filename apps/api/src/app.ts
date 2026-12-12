import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { ApiConfig } from './config/env.js';
import type { DependencyProbes } from './infrastructure/connections.js';
import type { AuthService } from './modules/auth/service.js';
import type { DocumentService } from './modules/documents/service.js';
import { authenticate } from './modules/auth/middleware.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { createDocumentRouter } from './modules/documents/routes.js';
import { createHealthRouter } from './modules/health/routes.js';
import { createIngestionRouter } from './modules/documents/ingestion-routes.js';
import type { DocumentIngestionService } from './modules/documents/ingestion-service.js';
import { requireJson } from './modules/documents/validation.js';
import { createConversationRouter } from './modules/conversations/routes.js';
import { createCitationRouter } from './modules/citations/routes.js';
import type { ConversationService } from './modules/conversations/service.js';
import type { ChatService } from './modules/chat/service.js';
import type { CitationService } from './modules/citations/service.js';
import { notFound, errorHandler } from './middleware/errors.js';

export function createApp(
  config: ApiConfig,
  probes: DependencyProbes,
  isShuttingDown = () => false,
  services?: {
    auth: AuthService;
    documents: DocumentService;
    ingestion: DocumentIngestionService;
    conversations: ConversationService;
    chat: ChatService;
    citations: CitationService;
  },
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cors({ origin: config.CORS_ALLOWED_ORIGINS, credentials: false }));
  app.use('/api/v1', createHealthRouter(probes, isShuttingDown));
  if (services) {
    app.use('/api/v1', authenticate(services.auth));
    app.use(
      '/api/v1',
      requireJson,
      express.json({ limit: '16kb', strict: true }),
    );
    app.use(
      '/api/v1',
      createIngestionRouter(services.ingestion, config.MAX_FILE_SIZE_BYTES),
    );
    app.use(
      '/api/v1/conversations',
      createConversationRouter(services.conversations, services.chat, config),
    );
    app.use('/api/v1/citations', createCitationRouter(services.citations));
    app.use('/api/v1/auth', createAuthRouter());
    app.use('/api/v1/documents', createDocumentRouter(services.documents));
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
