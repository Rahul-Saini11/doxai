import type { DependencyProbes } from '../../infrastructure/connections.js';

export async function checkReadiness(
  probes: DependencyProbes,
  isShuttingDown: () => boolean,
) {
  const results = await Promise.allSettled([probes.postgres(), probes.redis()]);
  const checks = {
    postgres: results[0].status === 'fulfilled' ? 'up' : 'down',
    redis: results[1].status === 'fulfilled' ? 'up' : 'down',
  };
  const ready =
    !isShuttingDown() &&
    results.every((result) => result.status === 'fulfilled');
  return { ready, body: { status: ready ? 'ready' : 'not_ready', checks } };
}
