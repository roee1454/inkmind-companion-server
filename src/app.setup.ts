import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import type { Env } from './platform/config/env.schema.js';

/** Settings every entry point shares: the real server, the OpenAPI export and the e2e tests. */
export function configureApp(app: INestApplication): void {
  // `/v1` for the API; the association files for universal/app links live at the host root.
  app.setGlobalPrefix('v1', {
    exclude: [
      '.well-known/{*path}',
      'favicon.ico',
      'icon-192.png',
      'icon-512.png',
    ],
  });
  // Behind Traefik the peer is the proxy on the Docker network: trust private hops, so `req.ip` is the
  // client's address (rate limits count unauthenticated requests by it). A public peer is never trusted.
  // The live stream (`/v1/stream`) is a plain WebSocket, not socket.io.
  app.useWebSocketAdapter(new WsAdapter(app));
  // Meta batches up to 3 MB of webhook updates in one call; Express's default 100 KB refused them (BC-078). The raw body
  // is still kept for the webhook signature.
  (app as NestExpressApplication).useBodyParser('json', { limit: '5mb' });
  (app as NestExpressApplication).set(
    'trust proxy',
    'loopback, linklocal, uniquelocal',
  );
  // Security headers (HSTS, nosniff, frame denial). No CSP here: Swagger UI needs inline scripts and the OAuth page sets its own;
  // cross-origin resource policy is relaxed because the web app, on another origin, reads API responses.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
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
