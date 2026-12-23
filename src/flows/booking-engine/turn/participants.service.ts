import { Injectable } from '@nestjs/common';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { TimerScheduler } from '../timers/scheduler.service.js';
import { mergeDetails } from './request.rules.js';
import { questionAfter } from './question.rules.js';
import type { RequestData } from './decision/decision.rules.js';

/** Open states in which a request waits for the customer to start it: nothing was asked about it yet. */
const NOT_STARTED = new Set<string>(['choosing_kind', 'choosing_artist']);
const FOR_CUSTOMER = new Set<string>(['choosing_kind', 'choosing_artist', 'collecting_details', 'choosing_slot', 'confirming_slot']);

/**
 * B-28 (Roee, 2026-12-16): each person a customer books for has a request of their own, and so an appointment, a
 * health form and a deposit. The requests are taken one after the other: one waiting for its turn is opened here
 * without a question or timers, and asked about (with its timers) once the request before it goes to staff.
 */
@Injectable()
export class ParticipantRequests {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: BookingRequestsService,
    private readonly questions: BotQuestionService,
    private readonly timers: TimerScheduler,
  ) {}

  /** A request for `participant` that waits its turn. What was said for it (a matching piece: the kind and the details) is kept. */
  async queue(tx: Tx, input: { customerId: string; conversationId: string; participant: string; data: RequestData }) {
    const said = { ...input.data.details, ...(input.data.bigPiece ? { bigPiece: true } : {}) };
    return this.requests.start(
      {
        customerId: input.customerId,
        conversationId: input.conversationId,
        participant: input.participant,
        ...(input.data.kind ? { kind: input.data.kind, state: 'choosing_artist' as const } : {}),
        ...(Object.keys(said).length ? { details: mergeDetails(null, said) } : {}),
      },
      tx,
    );
  }

  /**
   * After a turn that left nothing to ask: when the request the turn was about now waits for staff (or is done)
   * and another one waits for its turn, the bot moves on to it. Returns its question and who it is for.
   */
  async moveOn(input: {
    conversationId: string;
    customerId: string;
    question: BotQuestion | null;
    artists: { id: string; name: string; portfolioUrl: string | null }[];
    now: Date;
  }): Promise<{ question: BotQuestion; participant: string | null } | null> {
    if (input.question) return null;
    const open = await this.prisma.bookingRequest.findMany({
      where: { customerId: input.customerId, state: { notIn: ['approved', 'cancelled', 'abandoned'] } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, state: true, participant: true },
    });
    if (open.some((r) => FOR_CUSTOMER.has(r.state) && !NOT_STARTED.has(r.state))) return null;
    const next = open.find((r) => NOT_STARTED.has(r.state));
    if (!next || (next.participant === null && open.length < 2)) return null;
    const kind = next.state === 'choosing_kind' ? 'choose_kind' : 'choose_artist';
    const question = questionAfter({ do: 'ask', kind, targetId: next.id }, [], {
      requestId: next.id,
      artists: input.artists,
      offeredSlots: [],
      targets: [],
      askedAt: input.now.toISOString(),
      previous: null,
    })!;
    await this.prisma.$transaction((tx) => this.questions.set(tx, input.conversationId, question));
    // Its turn starts now: the nudge and the abandon timers count from the question, as for a request just opened.
    await this.timers.afterCommit([{ entity: 'booking_requests', id: next.id, event: 'created', from: next.state, to: next.state, effects: [] }], input.now);
    return { question, participant: next.participant };
  }
}
