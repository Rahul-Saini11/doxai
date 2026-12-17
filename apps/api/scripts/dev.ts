import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

// Read the shared local file only in this launcher; pass a strict API-only subset to the server.
const envFile = new URL('../../../.env', import.meta.url);
const local = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, 'utf8'))
  : {};
const worker = process.argv[2] === 'worker';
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
  'COGNITO_CLIENT_SECRET',
  'AUTH_COOKIE_SECRET',
  'AUTH_TRANSPORT',
  'AUTH_CSRF_SECRET',
  'AUTH_LOGIN_MAX_AGE_SECONDS',
  'AUTH_REFRESH_MAX_AGE_SECONDS',
  'AUTH_PROVIDER_TIMEOUT_MS',
  'AUTH_MAX_LOGINS_PER_USER',
  'TRUST_PROXY_CIDRS',
  'WEB_URL',
  'API_ORIGIN',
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
  'MAX_PENDING_INGESTIONS',
  'MAX_PENDING_INGESTIONS_PER_USER',
  'UPLOAD_LIMIT_PER_MINUTE',
  'MAX_JOB_ATTEMPTS',
  'UPLOAD_GRANT_TTL_SECONDS',
  'DOWNLOAD_GRANT_TTL_SECONDS',
  'DOWNLOAD_GRANT_LIMIT_PER_MINUTE',
];
const workerKeys = [
  'OPENAI_API_KEY',
  'OPENAI_EMBEDDING_MODEL',
  'MAX_PDF_PAGES',
  'MAX_EXTRACTED_CHARACTERS',
  'MAX_DOCUMENT_TOKENS',
  'MAX_EMBEDDING_TOKENS_PER_USER_DAY',
  'MAX_CHUNKS_PER_DOCUMENT',
  'CHUNK_SIZE',
  'CHUNK_OVERLAP',
  'EMBEDDING_BATCH_SIZE',
  'WORKER_CONCURRENCY',
  'PDF_PARSE_TIMEOUT_MS',
  'PDF_PARSE_MEMORY_MB',
  'INGESTION_LEASE_SECONDS',
  'INGESTION_TIMEOUT_MS',
  'RECONCILE_INTERVAL_MS',
];
const chatKeys = [
  'OPENAI_API_KEY',
  'OPENAI_EMBEDDING_MODEL',
  'OPENAI_CHAT_MODEL',
  'RETRIEVAL_TOP_K',
  'CONTEXT_TOP_K',
  'SEMANTIC_MAX_DISTANCE',
  'CHAT_MAX_QUESTION_BYTES',
  'CHAT_MAX_QUERY_BYTES',
  'CHAT_MAX_CONTEXT_BYTES',
  'CHAT_MAX_HISTORY_BYTES',
  'CHAT_MAX_INPUT_BYTES',
  'CHAT_MAX_OUTPUT_TOKENS',
  'CHAT_HISTORY_TURNS',
  'CHAT_TIMEOUT_MS',
  'AI_CALL_TIMEOUT_MS',
  'CHAT_LIMIT_PER_MINUTE',
  'CHAT_TOKENS_PER_USER_DAY',
  'MAX_CONCURRENT_CHATS',
  'MAX_CONCURRENT_CHATS_PER_USER',
  'MAX_CONVERSATIONS_PER_USER',
  'MAX_TURNS_PER_CONVERSATION',
];
const keys = worker
  ? [
      ...allowed.filter(
        (key) =>
          !key.startsWith('COGNITO_') &&
          !key.startsWith('AUTH_') &&
          ![
            'CORS_ALLOWED_ORIGINS',
            'TRUST_PROXY_CIDRS',
            'WEB_URL',
            'API_ORIGIN',
            'PORT',
            'DOWNLOAD_GRANT_LIMIT_PER_MINUTE',
          ].includes(key),
      ),
      ...workerKeys,
    ]
  : [...allowed, ...chatKeys];
const env: NodeJS.ProcessEnv = { NODE_ENV: 'development' };
for (const key of keys) {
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
    worker ? 'src/workers/main.ts' : 'src/server.ts',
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
