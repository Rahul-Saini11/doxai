import type { NextConfig } from 'next';
import { parseWebEnv } from './lib/env';
import { parseAuthEnv } from './lib/auth/config';

parseWebEnv(process.env);
parseAuthEnv(process.env);

const config: NextConfig = { poweredByHeader: false };
export default config;
