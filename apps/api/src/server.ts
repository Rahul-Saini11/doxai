import { pino } from 'pino';
import { createApp } from './app.js';
import { parseApiEnv } from './config/env.js';
import { createConnections } from './infrastructure/connections.js';

async function main() {
  const config = parseApiEnv(process.env);
  const logger = pino({
    level: config.LOG_LEVEL,
    base: { service: 'doxai-api' },
  });
  const connections = createConnections(config);
  let shuttingDown = false;
  void connections
    .connect()
    .catch(() =>
      logger.warn({ code: 'REDIS_UNAVAILABLE' }, 'Dependency unavailable'),
    );
  const app = createApp(config, connections.probes, () => shuttingDown);
  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ port: config.PORT }, 'API listening');
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;

  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    const deadline = setTimeout(() => {
      logger.error({ code: 'SHUTDOWN_TIMEOUT' }, 'Shutdown deadline exceeded');
      process.exit(1);
    }, config.SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    server.closeIdleConnections();
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await connections.close();
      clearTimeout(deadline);
      logger.info('API stopped');
    } catch {
      logger.error({ code: 'SHUTDOWN_FAILED' }, 'Shutdown failed');
      process.exitCode = 1;
    }
  }
  server.on('error', () => {
    logger.error({ code: 'LISTEN_FAILED' }, 'API failed to listen');
    void shutdown();
    process.exitCode = 1;
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });
}

void main().catch(() => {
  // Config and startup errors may contain connection secrets; never serialize them.
  process.stderr.write(
    'API startup failed: check required environment configuration.\n',
  );
  process.exitCode = 1;
});
