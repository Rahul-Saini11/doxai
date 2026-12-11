import { Router } from 'express';
import type { DependencyProbes } from '../../infrastructure/connections.js';
import { health, readiness } from './handlers.js';

export function createHealthRouter(
  probes: DependencyProbes,
  isShuttingDown: () => boolean,
) {
  return Router()
    .get('/health', health)
    .get('/ready', readiness(probes, isShuttingDown));
}
