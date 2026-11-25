import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { triggerSent } from '../../../domain/projects/lifecycle-trigger.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { LifecycleQueue } from '../messages/message.queue.js';
import { healingCheckMessage, whenOf } from '../messages/messages.rules.js';
import { healingCheckDue } from '../lifecycle.rules.js';
import {
  dispatchMessage,
  type LifecycleRunOptions,
} from '../lifecycle-run.rules.js';

const HOUR_MS = 60 * 60 * 1000;

/** The lifecycle messages that go to a customer about one appointment: the two reminders and the healing check. */
@Injectable()
export class LifecycleRemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly policy: ProjectPolicyService,
    private readonly settings: SettingsService,
  ) {}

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
      const typeLabel = apt.kind === 'consultation' ? 'לפגישת סקיצה' : 'לקעקוע';
      const when = whenOf(apt.startTime, timezone);
      const name = apt.customer.name || '';
      await dispatchMessage(this.queue, options, {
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
      const typeLabel = apt.kind === 'consultation' ? 'לפגישת סקיצה' : 'לקעקוע';
      const { timeStr } = whenOf(apt.startTime, timezone);
      await dispatchMessage(this.queue, options, {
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
              status: { in: ['pending', 'confirmed'] },
            },
          })) > 0
        : false;
      const message = healingCheckMessage({
        name: apt.customer.name,
        inviteNextSession: apt.project?.stage === 'in_progress' && !nextBooked,
      });
      await dispatchMessage(this.queue, options, {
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
}
