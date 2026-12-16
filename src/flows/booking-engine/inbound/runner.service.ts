import { Injectable, Logger } from '@nestjs/common';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { botSchedule, nextBotTime } from '../../../domain/settings/bot/bot-hours.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { isStaffNote } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { GUARD_FALLBACK } from '../reply/guard.rules.js';
import { ResponderService } from '../reply/responder.service.js';
import { TurnService } from '../turn/turn.service.js';
import { deliveryFor, pendingCustomerText } from './inbound.rules.js';
import { EngineTranscriber } from './transcriber.service.js';

/** A voice note that could not be transcribed (B-01). */
export const VOICE_UNHEARD = 'קיבלתי הודעה קולית אבל לא הצלחתי לשמוע אותה. אפשר לכתוב לי במילים? 🖤';
/** How far back the customer's unanswered messages are looked for. */
const RECENT_MESSAGES = 30;
/** At boot, customer messages this recent that got no turn are answered (a restart drops the in-memory wait). */
const UNANSWERED_HOURS = 6;
const UNANSWERED_MAX = 50;
/** The last messages the phraser reads, so it answers the person and not a form (Roee, 2026-12-14). */
const HISTORY_MESSAGES = 12;

export type RunOutcome = { ran: false; reason: 'not_bot' | 'nothing_to_read' } | { ran: false; reason: 'outside_hours'; at: Date } | { ran: true; delivery: 'send' | 'draft' };

/**
 * A customer turn end to end: who answers, the bot's hours, the
 * turn, the reply, and then send (free), keep as a draft for staff (supervised) or hand to staff.
 */
@Injectable()
export class EngineTurnRunner {
  private readonly logger = new Logger(EngineTurnRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly turns: TurnService,
    private readonly responder: ResponderService,
    private readonly engine: BookingEngineService,
    private readonly log: BotTurnLogService,
    private readonly messages: MessagesService,
    private readonly gateway: WhatsAppGateway,
    private readonly notifications: NotificationsService,
    private readonly transcriber: EngineTranscriber,
  ) {}

  async run(conversationId: string, now = new Date()): Promise<RunOutcome> {
    const [conversation, settings] = await Promise.all([
      this.prisma.conversation.findUniqueOrThrow({
        where: { id: conversationId },
        select: { control: true, botLevelOverride: true, customer: { select: { name: true, phone: true } } },
      }),
      this.settings.get(),
    ]);
    const delivery = deliveryFor(conversation.control, conversation.botLevelOverride ?? settings.botLevel);
    if (delivery === 'none') return { ran: false, reason: 'not_bot' };
    const at = nextBotTime(now, botSchedule(settings));
    if (at > now) return { ran: false, reason: 'outside_hours', at };

    await this.transcriber.transcribePending(conversationId);
    // In the order they reached the server, not by Meta's whole-second timestamps (B-59).
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'desc' }, { timestamp: 'desc' }],
      take: RECENT_MESSAGES,
      select: { id: true, direction: true, type: true, body: true, senderType: true, whatsappMessageId: true },
    });
    // Staff notes are not part of the conversation the bot reads.
    const recent = rows.filter((m) => !isStaffNote(m.whatsappMessageId)).reverse();
    // The latest message a turn read, by its place in the conversation (B-15).
    const read = await this.prisma.botTurn.findMany({ where: { conversationId, messageId: { in: recent.map((m) => m.id) } }, select: { messageId: true } });
    const readIds = new Set(read.map((r) => r.messageId));
    const pending = pendingCustomerText(recent, recent.findLast((m) => readIds.has(m.id))?.id ?? null);
    if (!pending) return { ran: false, reason: 'nothing_to_read' };
    // B-01: only voice notes, and none could be heard: the customer is asked to write, never left unanswered.
    if (!pending.text && !pending.mediaIds.length && pending.unheard) {
      await this.send(conversationId, conversation.customer.phone, VOICE_UNHEARD);
      return { ran: true, delivery: 'send' };
    }
    const lastBot = [...recent].reverse().find((m) => m.direction === 'outbound' && m.senderType === 'ai_bot')?.body ?? null;
    const lines = recent
      .filter((m) => m.body?.trim())
      .map((m) => ({ id: m.id, from: m.direction === 'inbound' ? ('customer' as const) : m.senderType === 'ai_bot' ? ('bot' as const) : ('staff' as const), text: m.body!.trim() }));
    // The interpreter reads the conversation before the new message; the phraser reads it with the message.
    const before = lines.filter((l) => !pending.ids.includes(l.id)).slice(-HISTORY_MESSAGES).map(({ from, text }) => ({ from, text }));
    const history = lines.slice(-HISTORY_MESSAGES).map(({ from, text }) => ({ from, text }));

    const turn = await this.turns.handle({ conversationId, messageId: pending.lastId, text: pending.text, history: before, now, mediaIds: pending.mediaIds });
    const composed = await this.responder.compose(turn, conversation.customer.name || null, { firstReply: lastBot === null, previous: lastBot, conversationId, history });
    // Never silent: a turn with nothing to say goes to staff with the fallback.
    const reply = composed.text || turn.decision.do === 'handoff' ? composed : { ...composed, text: GUARD_FALLBACK, needsStaff: true };
    // B-24: a cancel or move too close to the appointment is told "the studio will get back to you": staff take it.
    const closeCall = turn.steps.some((s) => s.entity === 'appointments' && s.effects.includes('hand_to_staff'));
    const handedOff = turn.decision.do === 'handoff' || reply.needsStaff || Boolean(reply.staffQuestion) || closeCall;
    if (closeCall) {
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'customer_asked_for_human'));
      await this.notifications
        .create({ title: 'ביטול או הזזה קרוב לתור', message: `${conversation.customer.name || 'לקוח'} ביקש לבטל או להזיז תור קרוב. הבוט אמר שהסטודיו יחזור אליו.`, type: 'warning', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`close-call notice failed: ${String(e)}`));
    }
    // "I'll check and get back to you" is a promise only staff can keep: they take the conversation (Roee, 2026-12-14).
    if (reply.staffQuestion) {
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query'));
      await this.askStaff(conversationId, conversation.customer.name, reply.staffQuestion);
    }
    // D2, E6: "I paid" with no photo: staff are told to look, since the money may have come in another way.
    if (turn.decision.do === 'reply' && (turn.decision.reply === 'send_proof' || turn.decision.reply === 'payment_noted'))
      await this.notifications
        .create({ title: 'לקוח אומר ששילם מקדמה', message: `${conversation.customer.name || 'לקוח'} כתב ששילם, בלי צילום. כדאי לבדוק אם הכסף הגיע.`, type: 'info', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`payment notice failed: ${String(e)}`));
    // "I passed it to the team": with nothing open to check it against, staff take the conversation.
    if (turn.decision.do === 'reply' && turn.decision.reply === 'payment_noted')
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query'));
    // X7: a blocked text goes out as the fallback, and the conversation goes to staff.
    if (reply.needsStaff && turn.decision.do !== 'handoff')
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system'));

    if (!reply.text) {
      await this.prisma.$transaction((tx) => this.log.end(tx, turn.turnId, { outcome: handedOff ? 'handed_off' : 'silent' }));
      return { ran: true, delivery };
    }
    // C8: at supervised only the model's wording waits for staff; studio texts and lists go out by themselves.
    if (delivery === 'draft' && !handedOff && reply.phrased) {
      // Staff send, edit or drop the draft (stage 6); the outcome is written then.
      await this.prisma.$transaction((tx) => this.log.draft(tx, turn.turnId, reply.text!));
      return { ran: true, delivery };
    }
    await this.send(conversationId, conversation.customer.phone, reply.text);
    await this.prisma.$transaction((tx) => this.log.end(tx, turn.turnId, { outcome: handedOff ? 'handed_off' : 'sent', replyText: reply.text }));
    return { ran: true, delivery: 'send' };
  }

  /**
   * A turn that threw: the customer is told someone will answer, and the conversation goes to staff, so
   * the message is not left unanswered. Itself never throws.
   */
  async fail(conversationId: string): Promise<void> {
    try {
      const conversation = await this.prisma.conversation.findUniqueOrThrow({
        where: { id: conversationId },
        select: { control: true, customer: { select: { phone: true } } },
      });
      if (conversation.control !== 'bot') return;
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query'));
      await this.send(conversationId, conversation.customer.phone, GUARD_FALLBACK);
    } catch (error) {
      this.logger.error(`fallback after a failed turn failed conv=${conversationId}`, error);
    }
  }

  /** Conversations the bot controls whose last message is the customer's, recent, with no turn for it (X4 after a restart). */
  async unanswered(now = new Date()): Promise<string[]> {
    const since = new Date(now.getTime() - UNANSWERED_HOURS * 3_600_000);
    const rows = await this.prisma.conversation.findMany({
      where: { control: 'bot', messages: { some: { direction: 'inbound', timestamp: { gte: since } } } },
      select: { id: true, messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, direction: true } } },
      take: UNANSWERED_MAX,
    });
    const last = rows.flatMap((r) => (r.messages[0]?.direction === 'inbound' ? [{ conversationId: r.id, messageId: r.messages[0].id }] : []));
    if (!last.length) return [];
    const turned = await this.prisma.botTurn.findMany({ where: { messageId: { in: last.map((l) => l.messageId) } }, select: { messageId: true } });
    const done = new Set(turned.map((t) => t.messageId));
    return last.filter((l) => !done.has(l.messageId)).map((l) => l.conversationId);
  }

  /** The bot said it will check a question with the studio: staff are told, so the promise is kept. */
  private async askStaff(conversationId: string, name: string | null, question: string): Promise<void> {
    await this.notifications
      .create({ title: 'שאלה של לקוח מחכה לתשובה', message: `${name || 'לקוח'}: ${question}. הבוט אמר שיבדוק ויחזור.`, type: 'info', link: conversationLink(conversationId) })
      .catch((e: unknown) => this.logger.warn(`staff question notice failed: ${String(e)}`));
  }

  private async send(conversationId: string, to: string, body: string): Promise<void> {
    if (!this.gateway.isConfigured()) {
      this.logger.warn(`conv=${conversationId} WhatsApp is not configured: reply not sent`);
      return;
    }
    const { wamid } = await this.gateway.client().sendText({ to, body });
    await this.messages.record({
      conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'ai_bot',
      type: 'text',
      body,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
    });
  }
}
