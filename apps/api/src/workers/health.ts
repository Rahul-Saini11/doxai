import { hostname } from 'node:os';
import { createDatabase } from '../infrastructure/database/index.js';
const url = process.env.DATABASE_URL;
if (!url) process.exit(1);
const db = createDatabase(url);
try {
  const row = await db.workerLease.findUnique({
    where: { id: `ingestion-worker-health:${hostname()}` },
  });
  process.exitCode = row && row.expiresAt > new Date() ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
