import { Injectable, Logger } from '@nestjs/common';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { addBotMinutes, botSchedule, nextBotTime } from '../../../domain/settings/bot/bot-hours.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { waitlistMachineState } from '../../../domain/waitlist/machine/machine.rules.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingTimerQueue } from './timer.queue.js';
import {
  holdDeadline,
  outdatedTimer,
  pausedIntervals,
  quietTimerDue,
  timersFor,
  type TimerContext,
  type TimerEntity,
  type TimerJob,
  type TimerSpec,
} from './timer.rules.js';

/** Timers that write to the customer wait for the bot's hours. */
// B-86: a hold that ends, a waitlist offer passed on and a waitlist entry that ends all message a customer, so they wait
// for the bot's hours too (a hold that would end at night lasts until the morning).
const CUSTOMER_MESSAGE_TIMERS = ['hold_reminder_due', 'reminder_due', 'nudge_due', 'review_due', 'next_session_due', 'hold_timer_due', 'offer_timer_due', 'expiry_due'];

/** Sets the timers that committed moves start. Runs after commit, so a rolled-back move sets none. */
@Injectable()
export class TimerScheduler {
  private readonly logger = new Logger(TimerScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly queue: BookingTimerQueue,
    private readonly policy: ProjectPolicyService,
  ) {}

  async afterCommit(steps: readonly EngineStep[], now = new Date()): Promise<void> {
    if (steps.length === 0) return;
    const settings = await this.settings.get();
    const base = { now, settings, schedule: botSchedule(settings) };
    for (const step of steps) {
      const ctx: TimerContext = { ...base, ...(await this.contextFor(step)) };
      for (const spec of timersFor(step, ctx)) await this.set(spec, now);
    }
  }

  /**
   * At boot: the timers of the confirmed appointments ahead, so one confirmed before a timer existed (BC-188) has it
   * too. A timer already waiting is kept, not doubled.
   */
  async setConfirmed(now = new Date()): Promise<void> {
    const ahead = await this.prisma.appointment.findMany({ where: { status: 'confirmed', startTime: { gt: now } }, select: { id: true } });
    await this.afterCommit(ahead.map(({ id }) => ({ entity: 'appointments', id, event: 'boot', from: 'held', to: 'confirmed', effects: [] })), now);
  }

  /** Schedules one timer for the target's current version, unless the target already left the timer's state. */
  async set(spec: TimerSpec, now = new Date(), scheduledAt = now): Promise<void> {
    const current = await this.current(spec.entity, spec.id);
    if (!current || current.state !== spec.state) return;
    const job: TimerJob = { ...spec, ...current, scheduledAt: scheduledAt.toISOString(), at: spec.at.toISOString() };
    await this.queue.schedule(job);
    this.logger.log(`timer ${spec.entity}:${spec.id} ${spec.event} at ${job.at}`);
  }

  /** The machine state and version of a timer's target, or null when it is gone. */
  async current(entity: TimerEntity, id: string): Promise<{ state: string; version: number } | null> {
    switch (entity) {
      case 'booking_requests':
        return this.prisma.bookingRequest.findUnique({ where: { id }, select: { state: true, version: true } });
      case 'deposits':
        return this.prisma.deposit.findUnique({ where: { id }, select: { state: true, version: true } });
      case 'appointments': {
        const a = await this.prisma.appointment.findUnique({ where: { id } });
        return a && { state: appointmentMachineState(a), version: a.version };
      }
      case 'waitlist': {
        const w = await this.prisma.waitlistEntry.findUnique({ where: { id } });
        return w && { state: waitlistMachineState(w.status), version: w.version };
      }
      case 'conversations': {
        const c = await this.prisma.conversation.findUnique({ where: { id }, select: { control: true } });
        return c && { state: c.control, version: 0 };
      }
      case 'parked_questions':
        return this.prisma.parkedQuestion.findUnique({ where: { id }, select: { state: true, version: true } });
    }
  }

  /** A reminder or end timer set for a time staff have since moved: a newer timer stands for it. */
  async outdated(job: TimerJob): Promise<boolean> {
    if (job.entity === 'conversations' && job.event === 'staff_idle_due') return this.staffAnswered(job);
    if (job.entity === 'conversations' && job.event === 'pause_ended') {
      const c = await this.prisma.conversation.findUnique({ where: { id: job.id }, select: { pausedUntil: true } });
      return c?.pausedUntil?.getTime() !== new Date(job.at).getTime();
    }
    if (job.entity !== 'appointments') return false;
    // B-85: while a proof or a flagged form waits for staff the hold clock is stopped: no "hours left" to remind of.
    if (job.event === 'hold_reminder_due') return (await this.holdDeadline(job.id)) === null;
    const a = await this.prisma.appointment.findUnique({ where: { id: job.id }, select: { startTime: true, durationMinutes: true, lateNoticeAt: true } });
    // BC-188: a customer who said they are late is expected later: nobody is asked whether they came.
    if (job.event === 'arrival_due' && a?.lateNoticeAt) return true;
    return a !== null && outdatedTimer(job, a);
  }

  /**
   * B-87: the staff reminder is for a customer left waiting. It is dropped when staff wrote after the customer's
   * last message, or when a newer customer message set a newer reminder (`remindStaff`).
   */
  private async staffAnswered(job: TimerJob): Promise<boolean> {
    const last = (direction: 'inbound' | 'outbound') =>
      this.prisma.message.findFirst({
        where: { conversationId: job.id, direction, ...(direction === 'outbound' ? { senderType: 'staff' as const } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
    const [customer, staff] = await Promise.all([last('inbound'), last('outbound')]);
    if (!customer) return true;
    if (staff && staff.createdAt > customer.createdAt) return true;
    return new Date(job.scheduledAt).getTime() < customer.createdAt.getTime() - 1_000;
  }

  /** B-87: a customer writes while staff hold the conversation: staff are reminded if nobody answers in time. */
  async remindStaff(conversationId: string, now = new Date()): Promise<void> {
    const settings = await this.settings.get();
    const at = addBotMinutes(now, settings.staffIdleReminderHours * 60, botSchedule(settings));
    await this.set({ entity: 'conversations', id: conversationId, event: 'staff_idle_due', state: 'staff', at }, now);
  }

  /** A later time for a timer that is not due yet, or null to fire it now. */
  async postponed(job: TimerJob, now: Date): Promise<{ at: Date; scheduledAt: Date } | null> {
    if (job.entity === 'booking_requests' && (job.event === 'nudge_due' || job.event === 'abandon_due')) {
      const r = await this.prisma.bookingRequest.findUnique({ where: { id: job.id }, select: { lastCustomerAt: true } });
      const due = quietTimerDue(job, r?.lastCustomerAt ?? null);
      if (due > now) return { at: due, scheduledAt: r?.lastCustomerAt ?? now };
    }
    if (job.entity === 'appointments' && job.event === 'hold_timer_due') {
      const deadline = await this.holdDeadline(job.id);
      if (deadline && deadline > now) return { at: deadline, scheduledAt: now };
    }
    if (CUSTOMER_MESSAGE_TIMERS.includes(job.event)) {
      const open = nextBotTime(now, botSchedule(await this.settings.get()));
      if (open > now) return { at: open, scheduledAt: now };
    }
    return null;
  }

  /** When the hold ends: its hours plus the time its deposit proof or flagged form waited for staff. Null while one waits. */
  async holdDeadline(appointmentId: string): Promise<Date | null> {
    const [a, deposit, forms, settings] = await Promise.all([
      this.prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } }),
      this.prisma.deposit.findUnique({ where: { appointmentId }, select: { id: true } }),
      this.prisma.healthForm.findMany({ where: { appointmentId }, select: { id: true } }),
      this.settings.get(),
    ]);
    const moves = async (entity: 'deposits' | 'health_forms', entityId: string) =>
      (
        await this.prisma.stateTransition.findMany({
          where: { entity, entityId, outcome: 'APPLIED' },
          orderBy: { createdAt: 'asc' },
          select: { to: true, createdAt: true },
        })
      ).map((m) => ({ to: m.to, at: m.createdAt }));
    const pauses = [
      ...(deposit ? pausedIntervals(await moves('deposits', deposit.id), ['proof_received']) : []),
      ...(await Promise.all(forms.map(async (f) => pausedIntervals(await moves('health_forms', f.id), ['staff_review'])))).flat(),
    ];
    return holdDeadline(a.createdAt, settings.holdHours, pauses);
  }

  private async contextFor(step: EngineStep): Promise<Partial<TimerContext>> {
    if (step.entity === 'appointments') {
      const a = await this.prisma.appointment.findUnique({ where: { id: step.id } });
      if (!a) return {};
      return step.to === 'completed' ? { appointment: a, healingPeriodDays: (await this.policy.resolved()).healingPeriodDays } : { appointment: a };
    }
    if (step.entity === 'conversations') {
      const c = await this.prisma.conversation.findUnique({ where: { id: step.id }, select: { pausedUntil: true } });
      return { pausedUntil: c?.pausedUntil ?? null };
    }
    if (step.entity === 'waitlist') {
      const w = await this.prisma.waitlistEntry.findUnique({ where: { id: step.id }, select: { currentAppointmentId: true, wantedStart: true, createdAt: true } });
      return { waitlistHasAppointment: Boolean(w?.currentAppointmentId), waitlistWantedStart: w?.wantedStart ?? null, ...(w ? { waitlistCreatedAt: w.createdAt } : {}) };
    }
    if (step.effects.includes('resume_hold')) {
      const owner =
        step.entity === 'deposits'
          ? await this.prisma.deposit.findUnique({ where: { id: step.id }, select: { appointmentId: true } })
          : await this.prisma.healthForm.findUnique({ where: { id: step.id }, select: { appointmentId: true } });
      const appointmentId = owner?.appointmentId;
      const deadline = appointmentId ? await this.holdDeadline(appointmentId) : null;
      return appointmentId && deadline ? { resumedHold: { appointmentId, deadline } } : {};
    }
    return {};
  }
}
