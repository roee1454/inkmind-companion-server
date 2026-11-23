import { Injectable, Logger } from '@nestjs/common';
import type { OutboxEvent, Prisma } from '../../generated/prisma/client.js';
import type { OutboxKind } from '../../generated/prisma/enums.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

export type OutboxOutcome =
  | { status: 'done' }
  | { status: 'retry'; error: string }
  | { status: 'failed'; error: string };

export type OutboxHandler = (payload: unknown) => Promise<OutboxOutcome>;

export const OUTBOX_MAX_ATTEMPTS = 8;
const BATCH_SIZE = 25;

/** Exponential backoff between attempts: 1, 2, 4 … minutes, capped at one hour. */
export function nextAttemptDelayMs(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts - 1)) * 60_000;
}

/** The only writer of `outbox_events`. Pass the change's own transaction so the row commits with it. */
export async function enqueueOutbox(
  tx: Tx,
  kind: OutboxKind,
  payload: Prisma.InputJsonValue,
  availableAt: Date = new Date(),
): Promise<void> {
  await tx.outboxEvent.create({
    data: { kind, payload, status: 'pending', attempts: 0, availableAt },
  });
}

/**
 * Drains `outbox_events`: side effects of deletes that live outside the database. A row is written in
 * the delete's own transaction, so a committed delete always leaves a row and a rolled-back one never
 * does. Handlers must be idempotent: a crash between the side effect and marking the row done runs it
 * again. Each module registers the handler of its own kind.
 */
@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private readonly handlers = new Map<string, OutboxHandler>();
  private running: Promise<number> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  register(kind: string, handler: OutboxHandler): void {
    this.handlers.set(kind, handler);
  }

  /** One drain at a time per process: a concurrent call joins the one running. Returns how many rows it handled. */
  drain(now: Date = new Date()): Promise<number> {
    this.running ??= this.drainOnce(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async drainOnce(now: Date): Promise<number> {
    const due = await this.prisma.outboxEvent.findMany({
      where: { status: 'pending', availableAt: { lte: now } },
      orderBy: { availableAt: 'asc' },
      take: BATCH_SIZE,
    });
    for (const row of due) {
      const handler = this.handlers.get(row.kind);
      const outcome: OutboxOutcome = handler
        ? await handler(row.payload).catch((e: unknown): OutboxOutcome => ({
            status: 'retry',
            error: e instanceof Error ? e.message : String(e),
          }))
        : { status: 'failed', error: `unknown outbox kind: ${row.kind}` };
      await this.settle(row, outcome, now);
    }
    return due.length;
  }

  private async settle(
    row: OutboxEvent,
    outcome: OutboxOutcome,
    now: Date,
  ): Promise<void> {
    const attempts = row.attempts + 1;
    if (outcome.status === 'done') {
      await this.prisma.outboxEvent.update({
        where: { id: row.id },
        data: { status: 'done', attempts, lastError: null, processedAt: now },
      });
      return;
    }
    if (outcome.status === 'failed' || attempts >= OUTBOX_MAX_ATTEMPTS) {
      this.logger.error(
        `giving up on ${row.kind} ${row.id} after ${attempts} attempts: ${outcome.error}`,
      );
      await this.prisma.outboxEvent.update({
        where: { id: row.id },
        data: {
          status: 'failed',
          attempts,
          lastError: outcome.error,
          processedAt: now,
        },
      });
      return;
    }
    await this.prisma.outboxEvent.update({
      where: { id: row.id },
      data: {
        attempts,
        lastError: outcome.error,
        availableAt: new Date(now.getTime() + nextAttemptDelayMs(attempts)),
      },
    });
  }
}
