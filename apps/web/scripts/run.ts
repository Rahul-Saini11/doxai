import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

// Read the shared local file only in this launcher; pass a strict web-only subset to Next.
const envFile = new URL('../../../.env', import.meta.url);
const local = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, 'utf8'))
  : {};
const allowed = [
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'SystemRoot',
  'NODE_ENV',
  'PORT',
  'TERM',
  'CI',
  'API_URL',
  'WEB_URL',
  'AUTH_SECRET',
  'AUTH_COGNITO_ID',
  'AUTH_COGNITO_SECRET',
  'AUTH_COGNITO_ISSUER',
  'COGNITO_DOMAIN',
  'NEXT_TELEMETRY_DISABLED',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
];
const env: NodeJS.ProcessEnv = {
  NODE_ENV: process.argv[2] === 'dev' ? 'development' : 'production',
};
for (const key of allowed) {
  const value =
    process.env[key] ??
    (['PORT', 'NODE_ENV'].includes(key) ? undefined : local[key]);
  if (value !== undefined) env[key] = value;
}
const mode = process.argv[2];
if (!mode || !['dev', 'build', 'start'].includes(mode))
  throw new Error('Invalid web command');
const child = spawn(
  process.execPath,
  [
    fileURLToPath(
      new URL('../../../node_modules/next/dist/bin/next', import.meta.url),
    ),
    mode,
    ...process.argv.slice(3),
  ],
  {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env,
    stdio: 'inherit',
  },
);
process.once('SIGINT', () => {
  child.kill('SIGINT');
});
process.once('SIGTERM', () => {
  child.kill('SIGTERM');
});
child.once('error', () => {
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
