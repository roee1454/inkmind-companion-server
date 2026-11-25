import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Inkmind API')
    .setDescription(
      'Single-tenant tattoo studio CRM: conversations, booking, calendar, payments.',
    )
    .setVersion('1.0.0')
    .addServer('http://localhost:3000')
    .addBearerAuth()
    .build();
  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
  // Nest lists paths and schemas in module order; sorting keeps the contract stable when code changes module.
  const byName = ([a]: [string, unknown], [b]: [string, unknown]) =>
    a < b ? -1 : 1;
  document.paths = Object.fromEntries(
    Object.entries(document.paths).sort(byName),
  );
  if (document.components?.schemas)
    document.components.schemas = Object.fromEntries(
      Object.entries(document.components.schemas).sort(byName),
    );
  return document;
}

/** Swagger UI at /docs and the raw document at /docs-json. */
export function setupOpenApi(app: INestApplication): OpenAPIObject {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document);
  return document;
}
