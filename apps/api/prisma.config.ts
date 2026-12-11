import { defineConfig } from 'prisma/config';

// Offline generation/formatting require no database; migrations must name their target.
const offline = process.argv.some((arg) =>
  ['generate', 'format', 'validate', 'diff'].includes(arg),
);
if (!process.env.DATABASE_URL && !offline)
  throw new Error('DATABASE_URL is required for database commands');
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://unused:unused@localhost:5432/unused',
  },
});
