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
const document = buildOpenApiDocument(app);
// Sorted so the file does not move when the order Nest registers modules in changes.
const sorted = <T>(record: Record<string, T> | undefined) =>
  Object.fromEntries(
    Object.entries(record ?? {}).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ),
  );
document.paths = sorted(document.paths);
if (document.components?.schemas)
  document.components.schemas = sorted(document.components.schemas);
const next = JSON.stringify(document, null, 2) + '\n';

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
