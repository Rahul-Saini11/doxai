import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { ApiConfig } from './config/env.js';
import type { DependencyProbes } from './infrastructure/connections.js';
import { checkReadiness } from './modules/health/service.js';

export function createApp(
  config: ApiConfig,
  probes: DependencyProbes,
  isShuttingDown = () => false,
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cors({ origin: config.CORS_ALLOWED_ORIGINS, credentials: false }));
  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'doxai-api' });
  });
  app.get('/api/v1/ready', async (_req, res) => {
    const result = await checkReadiness(probes, isShuttingDown);
    res.status(result.ready ? 200 : 503).json(result.body);
  });
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND' } });
  });
  const errorHandler: ErrorRequestHandler = (_error, _req, res, _next) => {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR' } });
  };
  app.use(errorHandler);
  return app;
}
