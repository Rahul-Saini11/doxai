import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';
export { PrismaClient, Prisma } from './generated/client.js';
export type {
  User,
  Document,
  DocumentVersion,
  UploadIntent,
} from './generated/client.js';

export function createDatabase(url: string) {
  const adapter = new PrismaPg({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 2000,
    query_timeout: 5000,
  });
  return new PrismaClient({ adapter });
}
