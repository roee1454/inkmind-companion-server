import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable, Logger } from '@nestjs/common';
import type { ConversationState } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { attribution } from '../appointments/appointment.rules.js';
import { kindOf } from '../appointments/appointment.mapper.js';
import { BotAppointmentsService } from '../bot/bot-appointments.service.js';
import { ConversationAdvanceService } from '../conversation-state/conversation-advance.service.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { ProjectPolicyService } from '../settings/project-policy/project-policy.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  LifecycleQueue,
  type LifecycleMessageJob,
} from './lifecycle-message.queue.js';
import { healingCheckMessage } from './lifecycle-messages.js';
import { healingCheckDue } from './lifecycle-rules.js';
import { effect, type LifecycleRunOptions } from './lifecycle-run.js';
import { triggerSent } from './triggers.js';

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

/** The lifecycle steps that belong to one appointment (or one conversation): reminders, healing, nudges, clean-up. */
@Injectable()
export class LifecycleAppointmentsService {
  private readonly logger = new Logger(LifecycleAppointmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly writer: AppointmentWriter,
    private readonly bookings: BotAppointmentsService,
    private readonly advance: ConversationAdvanceService,
    private readonly machine: ConversationStateService,
    private readonly policy: ProjectPolicyService,
    private readonly settings: SettingsService,
  ) {}

  /** In a dry run only the plan is recorded; otherwise the message is queued (the worker sends and marks it). */
  private dispatch(options: LifecycleRunOptions, job: LifecycleMessageJob) {
    return effect(
      options,
      {
        kind: 'message',
        trigger: job.triggerName,
        customerId: job.customerId,
        body: job.messageBody,
        target: job.onSuccess,
      },
      () => this.queue.enqueueMessage(job),
    );
  }

  /** Confirmed appointments starting between `minH` and `maxH` hours from now that were not reminded yet. */
  private async reminderCandidates(
    now: Date,
    minH: number,
    maxH: number,
    trigger: string,
  ) {
    const rows = await this.prisma.appointment.findMany({
      where: {
        status: 'confirmed',
        startTime: {
          gte: new Date(now.getTime() + minH * HOUR_MS),
          lte: new Date(now.getTime() + maxH * HOUR_MS),
        },
      },
      include: { customer: true, staff: true },
    });
    return rows.filter((a) => !triggerSent(a.lifecycleSent, trigger));
  }

  /** Reminder three days before: confirmed appointments 60 to 84 hours away. */
  async reminders3Days(
    now: Date,
    options: LifecycleRunOptions,
  ): Promise<number> {
    const { timezone } = await this.settings.get();
    const rows = await this.reminderCandidates(now, 60, 84, 'reminder_3d');
    for (const apt of rows) {
      const artistName = apt.staff?.name || 'הסטודיו';
      const typeLabel = apt.type === 'sketch' ? 'לפגישת סקיצה' : 'לקעקוע';
      const when = whenOf(apt.startTime, timezone);
      const name = apt.customer.name || '';
      await this.dispatch(options, {
        customerId: apt.customerId,
        triggerName: 'reminder_3d',
        templateName: 'appointment_reminder_3d',
        messageBody: [
          `היי ${name}! מתרגשים לקראת המפגש בעוד 3 ימים! ✨`,
          '',
          `🗓 מתי: יום ${when.dayName} ה-${when.dateStr} בשעה ${when.timeStr} אצל ${artistName}`,
          `🎨 סוג התור: ${typeLabel}`,
          '📍 איפה: שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!',
          '',
          'אם צריך לעדכן משהו מראש, אנחנו כאן תמיד לכל שאלה.',
        ].join('\n'),
        templateComponents: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: apt.customer.name || 'לקוח/ה יקר/ה' },
              { type: 'text', text: `${when.dayName} ה-${when.dateStr}` },
              { type: 'text', text: when.timeStr },
              { type: 'text', text: artistName },
            ],
          },
        ],
        onSuccess: {
          kind: 'appointment_trigger',
          appointmentId: apt.id,
          trigger: 'reminder_3d',
        },
      });
    }
    return rows.length;
  }

  /** Reminder one day before: confirmed appointments 18 to 30 hours away. */
  async reminders1Day(
    now: Date,
    options: LifecycleRunOptions,
  ): Promise<number> {
    const { timezone } = await this.settings.get();
    const rows = await this.reminderCandidates(now, 18, 30, 'reminder_1d');
    for (const apt of rows) {
      const artistName = apt.staff?.name || 'הסטודיו';
      const typeLabel = apt.type === 'sketch' ? 'לפגישת סקיצה' : 'לקעקוע';
      const { timeStr } = whenOf(apt.startTime, timezone);
      await this.dispatch(options, {
        customerId: apt.customerId,
        triggerName: 'reminder_1d',
        templateName: 'appointment_reminder_1d',
        messageBody: [
          `תזכורת! יש לך תור ${typeLabel} מחר בשעה ${timeStr} אצל ${artistName} 🎉`,
          '',
          '📍 איפה: שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!',
          '',
          '💡 כמה טיפים חשובים לקראת מחר:',
          '• לאכול ארוחה טובה ולשתות מספיק מים לפני ההגעה.',
          '• לישון טוב בלילה ולהימנע מצריכת אלכוהול וסמים.',
          '• להגיע בבגדים נוחים שמתאימים למיקום הקעקוע.',
          '',
          'יש לאשר שקיבלתם את ההודעה 👍🏽',
          '',
          'כאן לכל שאלה,',
          'צוות אינק מיינד ⚡️',
        ].join('\n'),
        templateComponents: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: apt.customer.name || 'לקוח/ה יקר/ה' },
              { type: 'text', text: timeStr },
              { type: 'text', text: artistName },
            ],
          },
        ],
        onSuccess: {
          kind: 'appointment_trigger',
          appointmentId: apt.id,
          trigger: 'reminder_1d',
        },
      });
    }
    return rows.length;
  }

  /**
   * Healing check: during the last week of the healing period after a session (not a consultation or
   * a touch-up). Between sessions with nothing booked it also invites booking the next one.
   */
  async healingFollowUp(
    now: Date,
    options: LifecycleRunOptions,
    healingPeriodDays?: number,
  ): Promise<number> {
    const days =
      healingPeriodDays ?? (await this.policy.resolved()).healingPeriodDays;
    const rows = await this.prisma.appointment.findMany({
      where: {
        status: 'completed',
        kind: 'session',
        startTime: { gte: new Date(now.getTime() - (days + 1) * 24 * HOUR_MS) },
      },
      include: { customer: true, project: true },
    });
    let count = 0;
    for (const apt of rows) {
      if (
        triggerSent(apt.lifecycleSent, 'healing_check') ||
        !healingCheckDue(apt.startTime.toISOString(), days, now)
      )
        continue;
      const nextBooked = apt.projectId
        ? (await this.prisma.appointment.count({
            where: {
              projectId: apt.projectId,
              status: { in: ACTIVE_APPOINTMENT_STATUSES },
            },
          })) > 0
        : false;
      const message = healingCheckMessage({
        name: apt.customer.name,
        inviteNextSession: apt.project?.stage === 'in_progress' && !nextBooked,
      });
      await this.dispatch(options, {
        customerId: apt.customerId,
        triggerName: 'healing_check',
        messageBody: message.body,
        templateName: message.templateName,
        templateComponents: message.templateComponents,
        onSuccess: {
          kind: 'appointment_trigger',
          appointmentId: apt.id,
          trigger: 'healing_check',
        },
      });
      count++;
    }
    return count;
  }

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
      await this.dispatch(options, {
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
      const consultation = kindOf(apt) === 'consultation';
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
          this.bookings.cancel(apt, {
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

/** The date and time as the old messages wrote them (he-IL, in the studio's zone). */
function whenOf(date: Date, timeZone: string) {
  const he = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('he-IL', { timeZone, ...options }).format(date);
  return {
    timeStr: he({ hour: '2-digit', minute: '2-digit', hour12: false }),
    dateStr: he({ day: '2-digit', month: '2-digit', year: 'numeric' }),
    dayName: he({ weekday: 'long' }).replace(/^יום\s+/, ''),
  };
}
