import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './platform/config/env.schema.js';
import { setupOpenApi } from './openapi/setup-openapi.js';
import { ensureStudioTimezone } from './platform/common/time/timezone.js';

async function bootstrap() {
  ensureStudioTimezone();
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);
  app.enableShutdownHooks();
  setupOpenApi(app);
  const port = app.get(ConfigService<Env, true>).get('PORT', { infer: true });
  await app.listen(port);
}
await bootstrap();
