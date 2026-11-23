import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { domainError } from '../errors/domain-error.js';
import type { AuthUser } from './auth-user.js';
import { IS_PUBLIC } from './public.decorator.js';

export interface AccessTokenPayload {
  sub: string;
}

/**
 * Global guard: every route needs a valid access token unless it is `@Public()`. The staff row is
 * read on each request, so deactivating someone, or changing their role, takes effect immediately
 * instead of when their token expires. Single tenant, so one indexed lookup is cheap.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw domainError(401, 'unauthorized', 'נדרשת התחברות.');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw domainError(401, 'token_invalid', 'ההתחברות פגה. יש להתחבר מחדש.');
    }

    const staff = await this.prisma.staff.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, name: true, email: true, active: true },
    });
    if (!staff?.active) {
      throw domainError(401, 'account_inactive', 'החשבון אינו פעיל.');
    }
    request.user = {
      id: staff.id,
      role: staff.role,
      name: staff.name,
      email: staff.email,
    };
    return true;
  }
}
