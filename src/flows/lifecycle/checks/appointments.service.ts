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
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import {
  HOLD_EXPIRY_HOURS,
  holdExpired,
  holdExpiredNotice,
} from '../lifecycle.rules.js';
import { whenOf } from '../messages/messages.rules.js';

const HOUR_MS = 60 * 60 * 1000;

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
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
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
   * A quoted hold the customer has not paid for 48 hours after the quote stops holding its slot (see
   * `holdExpired`). Staff are told, and a conversation waiting on that hold and no other goes back to
   * collecting info.
   */
  async stalePending(now: Date, options: LifecycleRunOptions): Promise<number> {
    const candidates = await this.prisma.appointment.findMany({
      where: {
        status: 'pending',
        quotedAt: {
          lte: new Date(now.getTime() - HOLD_EXPIRY_HOURS * HOUR_MS),
        },
      },
      include: {
        customer: { select: { name: true } },
        staff: { select: { name: true } },
        payments: {
          where: {
            kind: 'deposit',
            status: { in: ['pending_verification', 'verified'] },
          },
          select: { id: true },
        },
      },
      orderBy: { quotedAt: 'asc' },
    });
    if (candidates.length === 0) return 0;
    const { timezone } = await this.settings.get();
    let count = 0;
    for (const apt of candidates) {
      const conv = await this.prisma.conversation.findUnique({
        where: { customerId: apt.customerId },
      });
      const aboutThis =
        !!conv &&
        (conv.currentAppointmentId === null ||
          conv.currentAppointmentId === apt.id);
      const expired = holdExpired(
        {
          quotedAt: apt.quotedAt,
          hasDeposit: apt.payments.length > 0,
          receiptPending:
            Boolean(apt.paymentReceiptUrl) ||
            (aboutThis && conv.staffCallReason === 'receipt_verification'),
        },
        now,
      );
      if (!expired) continue;
      count++;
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
      const notice = holdExpiredNotice({
        customerName: apt.customer.name,
        kind: apt.kind,
        when: whenOf(apt.startTime, timezone),
        staffName: apt.staff?.name ?? null,
      });
      await effect(
        options,
        { kind: 'notify_hold_expired', appointmentId: apt.id },
        () =>
          this.notifications
            .create({
              ...notice,
              type: 'warning',
              link: conv ? conversationLink(conv.id) : '/calendar',
            })
            .catch(() => null),
      );
      if (!conv || !aboutThis || !RELEASABLE_STATES.includes(conv.state))
        continue;
      const otherHolds = await this.prisma.appointment.count({
        where: {
          customerId: apt.customerId,
          status: 'pending',
          id: { not: apt.id },
        },
      });
      if (otherHolds > 0) continue;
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
    return count;
  }
}
