// Writes openapi.json at the server root. `--check` fails (exit 1) when the committed file is stale.
// Runs from the compiled output (`pnpm openapi:export` builds first): Nest's dependency injection
// needs decorator metadata, which tsx/esbuild does not emit.
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { buildOpenApiDocument } from './setup-openapi.js';

const target = new URL('../../openapi.json', import.meta.url);
const check = process.argv.includes('--check');

const app = await NestFactory.create(AppModule, { logger: false });
configureApp(app);
// No app.init(): building the document needs routes, not a database connection.
const next = JSON.stringify(buildOpenApiDocument(app), null, 2) + '\n';

if (check) {
  const current = readFileSync(target, 'utf8');
  if (current !== next) {
    console.error(
      'openapi.json is stale. Run `pnpm openapi:export` and commit the result.',
    );
    process.exit(1);
  }
  console.log('openapi.json is up to date.');
} else {
  writeFileSync(target, next);
  console.log('openapi.json written.');
}
process.exit(0);
