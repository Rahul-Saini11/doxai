import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

// Read the shared local file only in this launcher; pass a strict API-only subset to the server.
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
  'TERM',
  'CI',
  'NODE_ENV',
  'PORT',
  'DATABASE_URL',
  'REDIS_URL',
  'CORS_ALLOWED_ORIGINS',
  'LOG_LEVEL',
  'DEPENDENCY_TIMEOUT_MS',
  'SHUTDOWN_TIMEOUT_MS',
  'COGNITO_USER_POOL_ID',
  'COGNITO_CLIENT_ID',
  'COGNITO_DOMAIN',
  'AWS_REGION',
  'AWS_S3_BUCKET',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'AWS_CONFIG_FILE',
  'AWS_SHARED_CREDENTIALS_FILE',
  'AWS_SDK_LOAD_CONFIG',
  'AWS_EC2_METADATA_DISABLED',
  'AWS_ROLE_ARN',
  'AWS_WEB_IDENTITY_TOKEN_FILE',
  'AWS_ROLE_SESSION_NAME',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
  'AWS_CONTAINER_CREDENTIALS_FULL_URI',
  'AWS_CONTAINER_AUTHORIZATION_TOKEN',
  'AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE',
  'MAX_FILE_SIZE_BYTES',
  'MAX_DOCUMENTS_PER_USER',
  'UPLOAD_GRANT_TTL_SECONDS',
  'DOWNLOAD_GRANT_TTL_SECONDS',
  'DOWNLOAD_GRANT_LIMIT_PER_MINUTE',
];
const env: NodeJS.ProcessEnv = { NODE_ENV: 'development' };
for (const key of allowed) {
  const value = process.env[key] ?? local[key];
  if (value !== undefined) env[key] = value;
}
const child = spawn(
  process.execPath,
  [
    fileURLToPath(
      new URL('../../../node_modules/tsx/dist/cli.mjs', import.meta.url),
    ),
    'watch',
    'src/server.ts',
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
