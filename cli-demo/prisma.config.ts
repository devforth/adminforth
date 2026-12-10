import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 no longer reads .env on its own
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  datasource: {
    url: env('DATABASE_FILE_URL'),
  },
});
