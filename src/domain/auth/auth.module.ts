import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../platform/common/auth/jwt-auth.guard.js';
import { RolesGuard } from '../../platform/common/auth/roles.guard.js';
import type { Env } from '../../platform/config/env.schema.js';
import { AuthController } from './auth.controller.js';
import { AccessTokensController } from './access-tokens/access-tokens.controller.js';
import { AccessTokensService } from './access-tokens/access-tokens.service.js';
import { AuthService } from './auth.service.js';
import { LoginCodeService } from './login-code/login-code.service.js';
import { StaffModule } from '../staff/staff.module.js';
import { TokenService, ACCESS_TOKEN_TTL_SECONDS } from './token.service.js';

/**
 * Global: it registers the default-deny guards for the whole app (token required unless `@Public()`,
 * then `@Roles()`), and exports the token service.
 * Guard order is registration order: throttle, authenticate, authorize.
 */
@Global()
@Module({
  imports: [
    StaffModule,
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: { expiresIn: ACCESS_TOKEN_TTL_SECONDS },
      }),
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
  ],
  controllers: [AuthController, AccessTokensController],
  providers: [
    AuthService,
    LoginCodeService,
    TokenService,
    AccessTokensService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService, AccessTokensService],
})
export class AuthModule {}
