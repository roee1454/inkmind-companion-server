import { Injectable, Logger } from '@nestjs/common';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { ConversationAdvanceService } from '../../../domain/conversations/state/advance.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { LifecycleQueue } from '../messages/message.queue.js';
import {
  effect,
  type LifecycleRunOptions,
  dispatchMessage,
} from '../lifecycle-run.rules.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';

const HOUR_MS = 60 * 60 * 1000;
export const STALE_PENDING_HOURS = 48;

/** Every step of a booking flow that waits on its hold, the health notice included. */
const RELEASABLE_STATES: ConversationState[] = [
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAIT_FINAL_CONFIRMATION',
];
const STALLED_STATES: ConversationState[] = [
  'WANTS_TO_BOOK',
  'COLLECTING_INFO',
  'AWAIT_PRICE_OFFER',
  'AWAIT_PAYMENT',
];

/** The lifecycle steps that act on an appointment or a stalled conversation: the nudge, the auto-complete, the expiry of a hold. */
@Injectable()
export class LifecycleAppointmentsService {
  private readonly logger = new Logger(LifecycleAppointmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly advance: ConversationAdvanceService,
    private readonly machine: ConversationStateService,
  ) {}

  /** A gentle nudge, once, 20 to 23.5 hours after the customer stopped answering mid-funnel (inside Meta's 24 h window). */
  async stalledConversations(
    now: Date,
    options: LifecycleRunOptions,
  ): Promise<number> {
    const rows = await this.prisma.conversation.findMany({
      where: {
        state: { in: STALLED_STATES },
        status: { not: 'escalated' },
        lastMessageAt: {
          gte: new Date(now.getTime() - 23.5 * HOUR_MS),
          lte: new Date(now.getTime() - 20 * HOUR_MS),
        },
      },
      include: { customer: true },
    });
    let count = 0;
    for (const conv of rows) {
      const info = (conv.tattooInfo as Record<string, unknown> | null) ?? {};
      if (info.stalledNudgeSent) continue;
      const name = conv.customer.name ? ` ${conv.customer.name}` : '';
      await dispatchMessage(this.queue, options, {
        customerId: conv.customerId,
        triggerName: 'stalled_nudge',
        messageBody: `היי${name}! ראינו שעצרנו באמצע התיאום. עדיין רלוונטי לבדוק מועדים או להמשיך? נשמח לעזור מאיפה שעצרנו :)`,
        onSuccess: { kind: 'stalled_nudge', conversationId: conv.id },
      });
      count++;
    }
    return count;
  }

  /**
   * Past confirmed appointments (over 24 h after the start). A consultation completes by itself and
   * the conversation moves on; a session or touch-up is closed by staff with its final price (the
   * daily digest lists the open ones), but the conversation leaves AWAITING_APPOINTMENT on schedule.
   */
  async pastConfirmed(
    now: Date,
    options: LifecycleRunOptions,
  ): Promise<number> {
    const threshold = new Date(now.getTime() - 24 * HOUR_MS);
    const rows = await this.prisma.appointment.findMany({
      where: { status: 'confirmed', startTime: { lte: threshold } },
    });
    let count = 0;
    for (const apt of rows) {
      const consultation = apt.kind === 'consultation';
      if (consultation) {
        await effect(
          options,
          { kind: 'complete_appointment', appointmentId: apt.id },
          () =>
            this.prisma
              .$transaction((tx) =>
                this.writer.update(
                  tx,
                  apt.id,
                  { status: 'completed' },
                  attribution('system', 'auto_complete_24h'),
                ),
              )
              .catch((e: unknown) =>
                this.logger.error(
                  `auto-completing ${apt.id} failed: ${String(e)}`,
                ),
              ),
        );
        count++;
      }
      const step = await this.advance
        .plan(apt, {
          upcomingAfter: threshold,
          reason: consultation
            ? 'sketch_appointment_completed_auto_advance'
            : 'tattoo_appointment_time_passed',
        })
        .catch(() => null);
      if (step) {
        await effect(
          options,
          {
            kind: 'transition_conversation',
            conversationId: step.conversationId,
            to: step.to,
            reason: step.reason,
          },
          () => this.advance.apply(step, 'system').catch(() => null),
        );
        if (!consultation) count++;
      }
    }
    return count;
  }

  /**
   * A pending appointment still pending 48 hours after it was created stops holding its slot, and a
   * conversation stuck waiting on it goes back to collecting info.
   */
  async stalePending(now: Date, options: LifecycleRunOptions): Promise<number> {
    const stale = await this.prisma.appointment.findMany({
      where: {
        status: 'pending',
        createdAt: {
          lt: new Date(now.getTime() - STALE_PENDING_HOURS * HOUR_MS),
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    for (const apt of stale) {
      await effect(
        options,
        { kind: 'cancel_stale_pending', appointmentId: apt.id },
        () =>
          this.active.cancel(apt, {
            actor: 'system',
            reason: 'hold_expired_48h',
            cancelledBy: 'system',
          }),
      );
      const conv = await this.prisma.conversation.findUnique({
        where: { customerId: apt.customerId },
      });
      if (!conv || !RELEASABLE_STATES.includes(conv.state)) continue;
      const reason = 'stale_pending_appointment_expired_48h';
      await effect(
        options,
        {
          kind: 'transition_conversation',
          conversationId: conv.id,
          to: 'COLLECTING_INFO',
          reason,
        },
        () =>
          this.machine
            .transition(conv.id, 'COLLECTING_INFO', { actor: 'system', reason })
            .catch(() => null),
      );
    }
    return stale.length;
  }
}
