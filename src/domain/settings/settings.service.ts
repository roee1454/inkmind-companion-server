import { Injectable } from '@nestjs/common';
import type { Prisma, Settings } from '../../generated/prisma/client.js';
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
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<Settings> {
    // `findFirst`, not `findUnique`: Prisma batches `findUnique` calls made in the same tick into one query
    // with `in`, which a boolean unique column cannot take, so two parallel reads (`Promise.all`) failed.
    const existing = await this.prisma.settings.findFirst({
      where: { singleton: true },
    });
    if (existing) return existing;
    try {
      return await this.prisma.settings.create({ data: SETTINGS_DEFAULTS });
    } catch (error) {
      // Two first reads at once: the loser finds the winner's row.
      if (isUniqueViolation(error))
        return this.prisma.settings.findFirstOrThrow({
          where: { singleton: true },
        });
      throw error;
    }
  }

  /** The setup checklist, written inside the caller's transaction that holds the row lock. */
  async setSetupChecklist(tx: Tx, value: Prisma.InputJsonValue): Promise<void> {
    await tx.settings.update({
      where: { singleton: true },
      data: { setupChecklist: value },
    });
  }

  async update(data: Prisma.SettingsUpdateInput): Promise<Settings> {
    await this.get();
    return this.prisma.settings.update({ where: { singleton: true }, data });
  }
}
