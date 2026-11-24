import type { INestApplication } from '@nestjs/common';

/** Settings every entry point shares: the real server, the OpenAPI export and the e2e tests. */
export function configureApp(app: INestApplication): void {
  // `/v1` for the API; the association files for universal/app links live at the host root.
  app.setGlobalPrefix('v1', { exclude: ['.well-known/{*path}'] });
}
