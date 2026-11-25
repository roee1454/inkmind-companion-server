import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './platform/config/env.schema.js';

/** Settings every entry point shares: the real server, the OpenAPI export and the e2e tests. */
export function configureApp(app: INestApplication): void {
  // `/v1` for the API; the association files for universal/app links live at the host root.
  app.setGlobalPrefix('v1', { exclude: ['.well-known/{*path}'] });
  // The web app calls the API from its own origin and sends the refresh cookie, so the origin is named, never `*`.
  const webOrigin = app.get(ConfigService<Env, true>).get('WEB_ORIGIN', {
    infer: true,
  });
  if (webOrigin)
    app.enableCors({
      origin: webOrigin,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Client'],
      maxAge: 600,
    });
}
