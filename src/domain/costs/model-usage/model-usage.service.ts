import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ModelUsage } from '../../../generated/prisma/client.js';
import { ModelMeter, type MeteredCall } from '../../../integrations/anthropic/model-meter.client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { toMicroUsd } from '../simulation-runs/simulation-runs.rules.js';

/** Adds every model call the bot makes to its day in `model_usage` (BC-196), a simulated customer's too: it is paid for. */
@Injectable()
export class ModelUsageService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meter: ModelMeter,
  ) {}

  onModuleInit(): void {
    this.meter.onCall((call) => this.add(call));
  }

  async add(call: MeteredCall, now = new Date()): Promise<void> {
    const { model, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = call;
    const day = new Date(now.toISOString().slice(0, 10));
    const used = { calls: 1, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, costMicroUsd: toMicroUsd(call.usd) };
    // Prisma runs this upsert as one INSERT ... ON CONFLICT, so calls that end together are all counted.
    await this.prisma.modelUsage.upsert({
      where: { day_model: { day, model } },
      create: { day, model, ...used },
      update: {
        calls: { increment: 1 },
        inputTokens: { increment: inputTokens },
        cacheReadTokens: { increment: cacheReadTokens },
        cacheWriteTokens: { increment: cacheWriteTokens },
        outputTokens: { increment: outputTokens },
        costMicroUsd: { increment: used.costMicroUsd },
      },
    });
  }

  /** The days from `from` up to `to` (not included). */
  between(from: Date, to: Date): Promise<ModelUsage[]> {
    return this.prisma.modelUsage.findMany({ where: { day: { gte: from, lt: to } }, orderBy: { day: 'asc' } });
  }
}
