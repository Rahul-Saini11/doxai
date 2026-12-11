import type { RequestHandler } from 'express';
import type { DependencyProbes } from '../../infrastructure/connections.js';
import { checkReadiness } from './service.js';

export const health: RequestHandler = (_req, res) => {
  res.json({ status: 'ok', service: 'doxai-api' });
};
export function readiness(
  probes: DependencyProbes,
  isShuttingDown: () => boolean,
): RequestHandler {
  return async (_req, res) => {
    const result = await checkReadiness(probes, isShuttingDown);
    res.status(result.ready ? 200 : 503).json(result.body);
  };
}
