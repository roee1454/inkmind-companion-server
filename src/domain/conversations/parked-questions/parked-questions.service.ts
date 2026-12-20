import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ParkedQuestionState, ParkedQuestionTopic } from '../../../generated/prisma/enums.js';
import type { MachineActor, MachineResult } from '../../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { OPEN_PARKED_STATES, parkedQuestionMachine, type ParkedQuestionMachineEffect, type ParkedQuestionMachineEvent, type ParkedQuestionMachineState } from './machine.rules.js';
import { askedAgainNotice, customerWordsOf, topicKeyOf } from './parked-questions.rules.js';

export interface ParkInput {
  conversationId: string;
  customerId: string;
  topic: ParkedQuestionTopic;
  question: string;
  customerWords?: string | null;
  bookingRequestId?: string | null;
  botTurnId?: string | null;
  messageId?: string | null;
  now?: Date;
}

/** What `park` did: a new question, the same one asked again (staff told, or not yet: once an hour), and its machine step. */
export type ParkResult =
  | { id: string; created: true }
  | { id: string; created: false; step: MachineResult<ParkedQuestionMachineState, ParkedQuestionMachineEffect> | null };

type MoveData = Omit<Prisma.ParkedQuestionUncheckedUpdateInput, 'state' | 'version'>;

const OPEN = [...OPEN_PARKED_STATES];

/** The parked questions of BC-087: the one writer of `parked_questions`. */
@Injectable()
export class ParkedQuestionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Parks a question, or counts it again when the same topic is still open in the conversation. The partial unique
   * index decides between the two, so two turns at once cannot open it twice.
   */
  async park(tx: Tx, input: ParkInput): Promise<ParkResult> {
    const now = input.now ?? new Date();
    const key = topicKeyOf(input.topic, input.question);
    const rows = await tx.$queryRaw<{ id: string; created: boolean; lastNoticeAt: Date }[]>`
      INSERT INTO "parked_questions" ("id", "conversationId", "customerId", "bookingRequestId", "botTurnId", "messageId", "topic", "topicKey", "question", "customerWords", "lastAskedAt", "lastNoticeAt", "updatedAt")
      VALUES (${randomUUID()}, ${input.conversationId}, ${input.customerId}, ${input.bookingRequestId ?? null}, ${input.botTurnId ?? null}, ${input.messageId ?? null},
              ${input.topic}::"ParkedQuestionTopic", ${key}, ${input.question.trim().slice(0, 300)}, ${customerWordsOf(input.customerWords)}, ${now}, ${now}, ${now})
      ON CONFLICT ("conversationId", "topicKey") WHERE "state" IN ('open', 'reminded', 'escalated')
      DO UPDATE SET "askCount" = "parked_questions"."askCount" + 1, "lastAskedAt" = EXCLUDED."lastAskedAt", "updatedAt" = EXCLUDED."updatedAt"
      RETURNING "id", (xmax = 0) AS "created", "lastNoticeAt"`;
    const row = rows[0]!;
    if (row.created) return { id: row.id, created: true };
    const step = askedAgainNotice(row.lastNoticeAt, now) ? await this.move(tx, row.id, 'asked_again', 'system', undefined, { lastNoticeAt: now }) : null;
    return { id: row.id, created: false, step };
  }

  async move(
    tx: Tx,
    id: string,
    event: ParkedQuestionMachineEvent,
    actor: MachineActor,
    actorId?: string,
    data: MoveData = {},
  ): Promise<MachineResult<ParkedQuestionMachineState, ParkedQuestionMachineEffect>> {
    const row = await tx.parkedQuestion.findUniqueOrThrow({ where: { id }, select: { id: true, state: true, version: true } });
    return runMachine(tx, {
      def: parkedQuestionMachine,
      entity: 'parked_questions',
      row,
      event,
      facts: {},
      actor,
      actorId,
      write: async (to, version) =>
        (await tx.parkedQuestion.updateMany({ where: { id, version }, data: { ...data, state: to, version: nextVersion(row.state, to) } })).count === 1,
    });
  }

  /** The questions a dropped draft promised to pass on: the customer never heard the promise. */
  async cancelForTurn(tx: Tx, botTurnId: string): Promise<string[]> {
    const open = await tx.parkedQuestion.findMany({ where: { botTurnId, state: { in: OPEN } }, select: { id: true } });
    const cancelled: string[] = [];
    for (const q of open) if ((await this.move(tx, q.id, 'draft_discarded', 'system', undefined, { resolution: 'draft_discarded' })).ok) cancelled.push(q.id);
    return cancelled;
  }

  /** Open questions of a conversation, oldest first: what the bot already passed on and must not promise again. */
  open(conversationId: string): Promise<{ id: string; topic: ParkedQuestionTopic; question: string }[]> {
    return this.prisma.parkedQuestion.findMany({ where: { conversationId, state: { in: OPEN } }, orderBy: { createdAt: 'asc' }, select: { id: true, topic: true, question: true } });
  }

  find(id: string) {
    return this.prisma.parkedQuestion.findUnique({ where: { id }, include: { customer: { select: { phone: true } } } });
  }

  /** For the staff list: open ones (default) or all, oldest first, with what the app shows beside each. */
  list(filter: { open: boolean; conversationId?: string }) {
    return this.prisma.parkedQuestion.findMany({
      where: { ...(filter.open ? { state: { in: OPEN } } : {}), ...(filter.conversationId ? { conversationId: filter.conversationId } : {}) },
      orderBy: { createdAt: 'asc' },
      include: {
        customer: { select: { name: true } },
        conversation: { select: { whatsappWindowExpiresAt: true, language: true } },
        bookingRequest: { select: { id: true, state: true, kind: true, staff: { select: { name: true } } } },
        answeredBy: { select: { name: true } },
      },
    });
  }

  /** How many questions wait in each conversation, for the inbox row. */
  async openCounts(conversationIds?: string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.parkedQuestion.groupBy({
      by: ['conversationId'],
      where: { state: { in: OPEN }, ...(conversationIds ? { conversationId: { in: conversationIds } } : {}) },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.conversationId, r._count._all]));
  }

  /** Staff messages that answered a parked question: the bot reads them as an aside, not as staff taking over. */
  async answerMessages(conversationId: string, since?: Date): Promise<Set<string>> {
    const rows = await this.prisma.parkedQuestion.findMany({
      where: { conversationId, answerMessageId: { not: null }, ...(since ? { answeredAt: { gte: since } } : {}) },
      select: { answerMessageId: true },
    });
    return new Set(rows.flatMap((r) => (r.answerMessageId ? [r.answerMessageId] : [])));
  }

  /** Whether a state still waits for staff. */
  static isOpen(state: ParkedQuestionState): boolean {
    return (OPEN as string[]).includes(state);
  }
}
