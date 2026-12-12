import { createConversationService } from './modules/conversations/service.js';
import { createChatService } from './modules/chat/service.js';
import { createCitationService } from './modules/citations/service.js';
import { pino } from 'pino';
import { createDocumentIngestionService } from './modules/documents/ingestion-service.js';
import { createIngestionQueue } from './queues/ingestion.js';
import { AppError } from './modules/errors.js';
import { createDatabase } from './infrastructure/database/index.js';
import { createAuthService } from './modules/auth/service.js';
import { createVerifier } from './infrastructure/cognito.js';
import { createPrivateStorage } from './infrastructure/storage.js';
import { createDocumentService } from './modules/documents/service.js';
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
  const db = createDatabase(config.DATABASE_URL);
  const verifier = createVerifier(config);
  const auth = createAuthService(
    db,
    (token) => verifier.verify(token),
    config.COGNITO_DOMAIN,
  );
  const storage = createPrivateStorage(config);
  const queue = createIngestionQueue(config.REDIS_URL, config.MAX_JOB_ATTEMPTS);
  const ingestion = createDocumentIngestionService(
    db,
    storage,
    queue,
    config,
    async (userId) => {
      try {
        if (
          !(await connections.consumeLimit(
            `upload-actions:${userId}`,
            config.UPLOAD_LIMIT_PER_MINUTE,
            60,
          ))
        )
          throw new AppError(429, 'RATE_LIMITED');
      } catch (error) {
        throw error instanceof AppError
          ? error
          : new AppError(503, 'RATE_LIMIT_UNAVAILABLE');
      }
    },
  );
  const documents = createDocumentService(
    db,
    storage,
    config.DOWNLOAD_GRANT_TTL_SECONDS,
    async (userId) => {
      try {
        if (
          !(await connections.consumeLimit(
            `download-grants:${userId}`,
            config.DOWNLOAD_GRANT_LIMIT_PER_MINUTE,
            60,
          ))
        )
          throw new AppError(429, 'RATE_LIMITED');
      } catch (error) {
        throw error instanceof AppError
          ? error
          : new AppError(503, 'RATE_LIMIT_UNAVAILABLE');
      }
    },
  );
  const conversations = createConversationService(db, config);
  const citations = createCitationService(db);
  const chat = createChatService(db, config, async (userId) => {
    try {
      if (
        !(await connections.consumeLimit(
          `chat-actions:${userId}`,
          config.CHAT_LIMIT_PER_MINUTE,
          60,
        ))
      )
        throw new AppError(429, 'RATE_LIMITED');
    } catch (error) {
      throw error instanceof AppError
        ? error
        : new AppError(503, 'RATE_LIMIT_UNAVAILABLE');
    }
  });
  let shuttingDown = false;
  void connections
    .connect()
    .catch(() =>
      logger.warn({ code: 'REDIS_UNAVAILABLE' }, 'Dependency unavailable'),
    );
  const probes = {
    ...connections.probes,
    postgres: async () => {
      await connections.probes.postgres();
      await db.$queryRaw`SELECT id FROM "User" LIMIT 1`;
      await db.$queryRaw`SELECT id FROM "DocumentChunk" LIMIT 1`;
      await db.$queryRaw`SELECT id FROM "Conversation" LIMIT 1`;
    },
  };
  const app = createApp(config, probes, () => shuttingDown, {
    auth,
    documents,
    ingestion,
    conversations,
    chat,
    citations,
  });
  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ port: config.PORT }, 'API listening');
  });
  server.requestTimeout = 30000;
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
      await Promise.all([queue.close(), connections.close(), db.$disconnect()]);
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
