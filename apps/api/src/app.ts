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
import type { AuthCookies } from './modules/auth/cookies.js';
import type { createCsrf } from './modules/auth/csrf.js';
import type { RateLimiter } from './infrastructure/rate-limits.js';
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
    cookies: AuthCookies;
    csrf: ReturnType<typeof createCsrf>;
    consume: RateLimiter;
    documents: DocumentService;
    ingestion: DocumentIngestionService;
    conversations: ConversationService;
    chat: ChatService;
    citations: CitationService;
  },
) {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY_CIDRS)
    app.set(
      'trust proxy',
      config.TRUST_PROXY_CIDRS.split(',').map((v) => v.trim()),
    );
  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(
    cors({
      origin: config.CORS_ALLOWED_ORIGINS,
      credentials: true,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      maxAge: 600,
    }),
  );
  app.use('/api/v1', createHealthRouter(probes, isShuttingDown));
  if (services) {
    app.use('/api/v1', services.csrf.protect);
    app.use('/api/v1', express.json({ limit: '16kb', strict: true }));
    app.use(
      '/api/v1/auth',
      createAuthRouter(
        services.auth,
        services.cookies,
        services.csrf,
        services.consume,
      ),
    );
    app.use('/api/v1', authenticate(services.auth, services.cookies));
    app.use(
      '/api/v1',
      createIngestionRouter(services.ingestion, config.MAX_FILE_SIZE_BYTES),
    );
    app.use(
      '/api/v1/conversations',
      createConversationRouter(services.conversations, services.chat, config),
    );
    app.use('/api/v1/citations', createCitationRouter(services.citations));
    app.use('/api/v1/documents', createDocumentRouter(services.documents));
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
