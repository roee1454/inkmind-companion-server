import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/helpers/test-database-url.js';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    env: { DATABASE_URL: testDatabaseUrl() },
    // e2e tests share one Postgres, so files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
