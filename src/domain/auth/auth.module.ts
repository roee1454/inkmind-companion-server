import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../platform/common/auth/jwt-auth.guard.js';
import { RolesGuard } from '../../platform/common/auth/roles.guard.js';
import type { Env } from '../../platform/config/env.schema.js';
import { AuthController } from './auth.controller.js';
import { AccessTokensController } from './access-tokens/access-tokens.controller.js';
import { AccessTokensService } from './access-tokens/access-tokens.service.js';
import { OAuthController } from './oauth/oauth.controller.js';
import { AuthorizePageService } from './oauth/authorize-page.service.js';
import { OAuthService } from './oauth/oauth.service.js';
import { AuthService } from './auth.service.js';
import { LoginCodeService } from './login-code/login-code.service.js';
import { StaffModule } from '../staff/staff.module.js';
import { GoogleCalendarApiModule } from '../../integrations/google-calendar/google-calendar-api.module.js';
import { PasskeysController } from './passkeys/passkeys.controller.js';
import { PasskeysService } from './passkeys/passkeys.service.js';
import { WebSessionDelivery } from './web-session.service.js';
import { GoogleSignInController } from './google-signin/google-signin.controller.js';
import { GoogleSignInService } from './google-signin/google-signin.service.js';
import { TokenService, ACCESS_TOKEN_TTL_SECONDS } from './token.service.js';
import { throttleTracker } from './throttle.rules.js';

/**
 * Global: it registers the default-deny guards for the whole app (token required unless `@Public()`,
 * then `@Roles()`), and exports the token service.
 * Guard order is registration order: throttle, authenticate, authorize.
 */
@Global()
@Module({
  imports: [
    StaffModule,
    GoogleCalendarApiModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [JwtService],
      useFactory: (jwt: JwtService) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
        skipIf: () => process.env.NODE_ENV === 'test',
        getTracker: (req) =>
          throttleTracker(req as Parameters<typeof throttleTracker>[0], (t) =>
            jwt.verify<{ sub?: unknown }>(t),
          ),
      }),
    }),
  ],
  controllers: [
    AuthController,
    AccessTokensController,
    OAuthController,
    PasskeysController,
    GoogleSignInController,
  ],
  providers: [
    AuthService,
    LoginCodeService,
    TokenService,
    AccessTokensService,
    AuthorizePageService,
    OAuthService,
    PasskeysService,
    GoogleSignInService,
    WebSessionDelivery,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService, AccessTokensService],
})
export class AuthModule {}
