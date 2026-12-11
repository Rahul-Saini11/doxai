import type { NextConfig } from 'next';
import { parseWebEnv } from './lib/env';

parseWebEnv(process.env);

const config: NextConfig = { poweredByHeader: false };
export default config;
