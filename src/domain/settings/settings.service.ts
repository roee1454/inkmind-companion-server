import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma, Settings } from '../../generated/prisma/client.js';
import type { Env } from '../../platform/config/env.schema.js';
import { isUniqueViolation } from '../../platform/prisma/prisma-errors.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import { SETTINGS_DEFAULTS } from './settings.rules.js';

/**
 * The studio's single `Settings` row. It is created on first read, so callers never handle "no
 * settings yet" and never fall back to hard-coded values. The sub-areas (studio, AI, policy,
 * project policy) are separate services that read and write through this one.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async get(): Promise<Settings> {
    // `findFirst`, not `findUnique`: Prisma batches `findUnique` calls made in the same tick into one query
    // with `in`, which a boolean unique column cannot take, so two parallel reads (`Promise.all`) failed.
    const existing = await this.prisma.settings.findFirst({
      where: { singleton: true },
    });
    if (existing) return existing;
    try {
      return await this.prisma.settings.create({
        data: {
          ...SETTINGS_DEFAULTS,
          paymentInstructions:
            this.config
              .get('STUDIO_PAYMENT_INSTRUCTIONS', { infer: true })
              ?.trim() || null,
        },
      });
    } catch (error) {
      // Two first reads at once: the loser finds the winner's row.
      if (isUniqueViolation(error))
        return this.prisma.settings.findFirstOrThrow({
          where: { singleton: true },
        });
      throw error;
    }
  }

  /**
   * Read-modify-write of the setup checklist under a row lock, so two simultaneous changes both
   * survive. `change` receives the stored JSON and returns the whole new value, which it parses
   * itself (a JSON column is read only through a Zod schema).
   */
  async changeSetupChecklist<T extends object>(
    change: (stored: Prisma.JsonValue) => T,
  ): Promise<T> {
    await this.get();
    return this.prisma.$transaction(async (tx: Tx) => {
      await tx.$queryRaw`SELECT id FROM "settings" WHERE singleton = true FOR UPDATE`;
      const row = await tx.settings.findUniqueOrThrow({
        where: { singleton: true },
        select: { setupChecklist: true },
      });
      const next = change(row.setupChecklist);
      await tx.settings.update({
        where: { singleton: true },
        data: { setupChecklist: next as unknown as Prisma.InputJsonValue },
      });
      return next;
    });
  }

  async update(data: Prisma.SettingsUpdateInput): Promise<Settings> {
    await this.get();
    return this.prisma.settings.update({ where: { singleton: true }, data });
  }
}
