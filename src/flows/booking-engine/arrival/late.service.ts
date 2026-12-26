import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateText, Output } from 'ai';
import type { Subscription } from 'rxjs';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { isStaffNote } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { lineText, readableBody } from '../inbound/inbound.rules.js';
import { nowLabel } from '../interpret/context.rules.js';
import { LATE_PROMPT } from '../prompts/prompts.loader.js';
import { slotVars } from '../reply/text.rules.js';
import { buildLateInput, checkLate, type LateOutput, lateSchema, READ_AFTER_MS, READ_BEFORE_MS, type TimedLine } from './late.rules.js';

/** Lines written one after the other are read together. */
const QUIET_MS = 5_000;
const READ_TIMEOUT_MS = 15_000;
const RECENT_MESSAGES = 30;

/**
 * BC-187: around an appointment's hour the conversation is read, whoever controls it, for a customer who is late. When
 * they settled a later hour with staff the appointment moves to it, in Google Calendar too, and staff are told. An
 * hour that runs into the artist's next appointment moves nothing: staff decide.
 */
@Injectable()
export class LateArrivals implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LateArrivals.name);
  private readonly waiting = new Map<string, NodeJS.Timeout>();
  private subscription: Subscription | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly models: ModelProvider,
    private readonly writer: AppointmentWriter,
    private readonly notifications: NotificationsService,
    private readonly simulationRuns: SimulationRuns,
  ) {}

  onModuleInit(): void {
    // Tests read when they choose to, like the timers.
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.subscription = this.events.stream.subscribe((e) => {
      if (e.type === 'message.created') this.readSoon(e.conversationId);
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    for (const timer of this.waiting.values()) clearTimeout(timer);
  }

  private readSoon(conversationId: string): void {
    clearTimeout(this.waiting.get(conversationId));
    this.waiting.set(
      conversationId,
      setTimeout(() => {
        this.waiting.delete(conversationId);
        this.read(conversationId).catch((error: unknown) => this.logger.error(`late reading failed conv=${conversationId}`, error));
      }, QUIET_MS),
    );
  }

  async read(conversationId: string, now = new Date()): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { customerId: true, customer: { select: { name: true, phone: true } } } });
    if (!conversation) return;
    const appointment = await this.prisma.appointment.findFirst({
      where: { customerId: conversation.customerId, status: 'confirmed', startTime: { gte: new Date(now.getTime() - READ_AFTER_MS), lte: new Date(now.getTime() + READ_BEFORE_MS) } },
      orderBy: { startTime: 'asc' },
    });
    if (!appointment) return;
    const lines = await this.linesOf(conversationId, now);
    const last = lines.at(-1);
    // The bot's own line settles nothing, so there is nothing new to read after it.
    const unread = lines.filter((l) => l.from !== 'bot' && (!appointment.lateReadAt || l.at > appointment.lateReadAt));
    if (!last || !unread.length) return;

    const read = await this.simulationRuns.pay(conversation.customer.phone, () => this.ask(lines, appointment, now));
    if (read.over || !read.value) return;
    const { noticeAt, newStart } = checkLate(read.value, lines, { startTime: appointment.startTime, readUntil: appointment.lateReadAt });
    const clash = newStart && (await this.clash(appointment, newStart));
    const moved = await this.prisma.$transaction(async (tx) => {
      // Moved or closed by staff while the model read: their word stands.
      const current = await tx.appointment.findUnique({ where: { id: appointment.id } });
      if (current?.status !== 'confirmed' || current.startTime.getTime() !== appointment.startTime.getTime()) return null;
      return this.writer.update(
        tx,
        appointment.id,
        { lateReadAt: last.at, ...(noticeAt ? { lateNoticeAt: noticeAt } : {}), ...(newStart && !clash ? { startTime: newStart } : {}) },
        attribution('bot', 'late_arrival'),
      );
    });
    if (!moved || !newStart) return;

    const who = conversation.customer.name || 'הלקוח';
    if (clash) {
      await this.tell(appointment, conversationId, 'warning', 'איחור שמתנגש עם תור אחר', `סגרתם עם ${who} על ${slotVars(newStart).time}, אבל זה נכנס לתור הבא של המקעקע ב־${slotVars(clash).time}. התור לא הוזז, צריך להחליט מה עושים.`);
      return;
    }
    await this.writer.announceVacated(moved.before, moved.after);
    await this.writer.announceChanged(appointment.id);
    this.events.emit({ type: 'appointment.updated', appointmentId: appointment.id });
    await this.tell(appointment, conversationId, 'info', 'התור הוזז בגלל איחור', `התור של ${who} עבר מ־${slotVars(appointment.startTime).time} ל־${slotVars(newStart).time}, לפי מה שסגרתם בשיחה.`);
  }

  private async ask(lines: TimedLine[], a: Appointment, now: Date): Promise<LateOutput | null> {
    try {
      const { output } = await generateText({
        model: this.models.late(),
        system: LATE_PROMPT,
        prompt: buildLateInput(lines, nowLabel(a.startTime), nowLabel(now)),
        output: Output.object({ schema: lateSchema }),
        providerOptions: { anthropic: { effort: 'low' } },
        abortSignal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      return output;
    } catch (error) {
      // Nothing is marked as read, so the next message reads these lines too.
      this.logger.warn(`late reading failed appointment=${a.id}: ${String(error)}`);
      return null;
    }
  }

  private async linesOf(conversationId: string, now: Date): Promise<TimedLine[]> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, createdAt: { gte: new Date(now.getTime() - READ_BEFORE_MS) } },
      orderBy: { createdAt: 'desc' },
      take: RECENT_MESSAGES,
      select: { direction: true, senderType: true, type: true, body: true, transcript: true, platformKind: true, forwarded: true, whatsappMessageId: true, createdAt: true },
    });
    return rows
      .reverse()
      .filter((m) => !isStaffNote(m.whatsappMessageId))
      .map((m): TimedLine => ({ from: m.direction === 'inbound' ? 'customer' : m.senderType === 'ai_bot' ? 'bot' : 'staff', at: m.createdAt, text: lineText({ ...m, body: readableBody(m) }) }))
      .filter((l) => l.text);
  }

  /** The start of the artist's appointment the new hour runs into, or null. */
  private async clash(a: Appointment, start: Date): Promise<Date | null> {
    if (!a.staffId) return null;
    const minutes = (row: { durationMinutes: number | null }) => (row.durationMinutes ?? 120) * 60_000;
    const next = await this.prisma.appointment.findFirst({
      where: { id: { not: a.id }, staffId: a.staffId, status: { in: ['pending', 'confirmed'] }, startTime: { gte: a.startTime, lt: new Date(start.getTime() + minutes(a)) } },
      orderBy: { startTime: 'desc' },
      select: { startTime: true, durationMinutes: true },
    });
    return next && next.startTime.getTime() + minutes(next) > start.getTime() ? next.startTime : null;
  }

  private async tell(a: Appointment, conversationId: string, type: 'info' | 'warning', title: string, message: string): Promise<void> {
    await this.notifications
      .create({ title, message, type, link: conversationLink(conversationId), about: { customerId: a.customerId, staffIds: [a.staffId] } })
      .catch((error: unknown) => this.logger.warn(`late notice failed: ${String(error)}`));
  }
}
