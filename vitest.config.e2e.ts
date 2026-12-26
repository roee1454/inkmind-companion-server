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
    env: {
      DATABASE_URL: testDatabaseUrl(),
      // Fixed fake integration credentials: tests never read the developer's real `.env` secrets.
      WHATSAPP_PHONE_NUMBER_ID: 'PN_TEST',
      WHATSAPP_ACCESS_TOKEN: 'TOKEN_TEST',
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-test',
      WHATSAPP_APP_SECRET: 'app-secret-test',
      WHATSAPP_BUSINESS_ACCOUNT_ID: 'WABA_TEST',
      HEALTH_DECLARATION_WEBHOOK_SECRET: 'health-secret-test',
      // Fixed too: tests that assert a link read it from here, and `.env` changes with where the developer's phone connects.
      APP_URL: 'http://localhost:3000',
      WEB_ORIGIN: 'http://localhost:8080',
      MCP_ENABLED: 'true',
      PUBLIC_API_URL: 'https://api.test.example',
      DEV_TOOLS_ENABLED: 'true',
      ANTHROPIC_API_KEY: '',
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
    },
    // e2e tests share one Postgres, so files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
