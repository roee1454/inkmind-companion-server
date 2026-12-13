import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Env } from '../../../platform/config/env.schema.js';

/** `/simulation` exists only where `SIMULATION_TOKEN` is set (404 elsewhere), and then only for a caller who sends it. */
@Injectable()
export class SimulationTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get('SIMULATION_TOKEN', { infer: true });
    if (!expected) throw new NotFoundException();
    const header = context.switchToHttp().getRequest<Request>().headers[
      'x-simulation-token'
    ];
    const given = Buffer.from(
      Array.isArray(header) ? header[0] : (header ?? ''),
    );
    const want = Buffer.from(expected);
    if (given.length !== want.length || !timingSafeEqual(given, want))
      throw domainError('unauthorized');
    return true;
  }
}
