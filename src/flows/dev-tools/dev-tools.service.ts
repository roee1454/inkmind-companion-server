import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Env } from '../../platform/config/env.schema.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { DevResetResultDto, DevResetScope } from './dev-tools.dto.js';

/** Tables to empty per scope, in an order that respects the foreign keys (payments restrict their project). */
export const RESET_PLAN: Record<DevResetScope, readonly string[]> = {
  conversations: ['messages', 'conversations'],
  appointments: ['appointments'],
  payments: ['payments'],
  projects: ['payments', 'appointments', 'projects'],
  customers: ['payments', 'customers'],
};

/** Wipes test data on a development deployment. Raw `DELETE`, on purpose: payments are voided, never deleted, in the
 *  product, and this is the one place that is not the product. Off unless `DEV_TOOLS_ENABLED=true`. */
@Injectable()
export class DevToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  get enabled(): boolean {
    return this.config.get('DEV_TOOLS_ENABLED', { infer: true });
  }

  async reset(scope: DevResetScope): Promise<DevResetResultDto> {
    if (!this.enabled) throw domainError('dev_tools_disabled');
    const deleted: Record<string, number> = {};
    await this.prisma.$transaction(async (tx) => {
      for (const table of RESET_PLAN[scope]) {
        // Table names come from RESET_PLAN above, never from the request.
        deleted[table] = await tx.$executeRawUnsafe(`DELETE FROM "${table}"`);
      }
      // The log outlives its rows by design; a reset starts it over for what it removed.
      if (scope === 'customers' || scope === 'projects')
        await tx.$executeRawUnsafe(
          `DELETE FROM "state_transitions" WHERE "entity" IN ('appointments','projects','conversations','payments')`,
        );
      else if (scope === 'conversations')
        await tx.$executeRawUnsafe(
          `DELETE FROM "state_transitions" WHERE "entity" = 'conversations'`,
        );
      else if (scope === 'appointments')
        await tx.$executeRawUnsafe(
          `DELETE FROM "state_transitions" WHERE "entity" = 'appointments'`,
        );
      else
        await tx.$executeRawUnsafe(
          `DELETE FROM "state_transitions" WHERE "entity" = 'payments'`,
        );
    });
    return { scope, deleted };
  }
}
