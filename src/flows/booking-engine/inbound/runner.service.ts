import { Injectable, Logger } from '@nestjs/common';
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { CustomerBlacklist } from '../../../domain/customers/blacklist/blacklist.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { botSchedule, nextBotTime } from '../../../domain/settings/bot/bot-hours.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { isStaffNote, STAFF_NOTE_PREFIX } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { GUARD_FALLBACK } from '../reply/guard.rules.js';
import { ResponderService } from '../reply/responder.service.js';
import { RichSender } from '../reply/rich/rich-sender.service.js';
import { TurnSupersededError } from '../booking-engine.rules.js';
import { type TurnResult, TurnService } from '../turn/turn.service.js';
import { toldLanguage } from '../turn/words.rules.js';
import { ConversationControlService } from '../../../domain/conversations/control/control.service.js';
import type { BotLanguage } from '../../../generated/prisma/enums.js';
import { deliveryFor, isAcknowledgement, lineText, MAX_TURN_RESTARTS, pendingCustomerText, saidAtOf, staffStretch, quotedLine, readableBody, unreadableReply, windowClosesFirst } from './inbound.rules.js';
import { EngineEscalations } from './escalation.service.js';
import { readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { EngineTranscriber } from './transcriber.service.js';
import { CustomerIntakeService } from '../../../domain/customers/intake/intake.service.js';
import { caughtSummary } from '../interpret/catch-up.rules.js';
import { bookingRequestMachine } from '../../../domain/booking-requests/machine/machine.rules.js';
import { HANDOFF_DETAILS, HANDOFF_REASON } from '../turn/handoff.rules.js';
import type { ParkedAsk } from '../reply/parked.rules.js';

/** A voice note that could not be transcribed (B-01). */
export const VOICE_UNHEARD = 'קיבלתי הודעה קולית אבל לא הצלחתי לשמוע אותה. אפשר לכתוב לי במילים? 🖤';
/** How far back the customer's unanswered messages are looked for. */
const RECENT_MESSAGES = 30;
/** At boot, customer messages this recent with no turn are answered: a weekend is covered (B-18, BC-078). */
const UNANSWERED_HOURS = 72;
const UNANSWERED_MAX = 50;
/** The last messages the phraser reads, so it answers the person and not a form (Roee, 2026-12-14). */
const HISTORY_MESSAGES = 12;
/** BC-087: how a staff answer to a parked question reads to the bot: an aside, not staff taking the conversation. */
const ANSWER_MARK = '(תשובת הצוות לשאלה שהבוט העביר אליהם)';

export type RunOutcome = { ran: false; reason: 'not_bot' | 'nothing_to_read' | 'window_closed' | 'flood' | 'simulation_over' } | { ran: false; reason: 'outside_hours'; at: Date } | { ran: true; delivery: 'send' | 'draft' };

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
    private readonly control: ConversationControlService,
    private readonly escalations: EngineEscalations,
    private readonly simulationRuns: SimulationRuns,
    private readonly blacklist: CustomerBlacklist,
    private readonly intake: CustomerIntakeService,
    private readonly rich: RichSender,
  ) {}

  /** `pickUp`: given back by staff; with nothing unanswered the bot goes on from what they settled (BC-180), or asks its open question again (B-30). */
  async run(conversationId: string, now = new Date(), opts: { pickUp?: boolean; onStart?: () => Promise<void>; restarts?: number; unanswered?: string[] } = {}): Promise<RunOutcome> {
    const restarts = opts.restarts ?? 0;
    const [conversation, settings] = await Promise.all([
      this.prisma.conversation.findUniqueOrThrow({
        where: { id: conversationId },
        select: { control: true, botLevelOverride: true, botQuestion: true, language: true, whatsappWindowExpiresAt: true, customerId: true, customer: { select: { name: true, phone: true } } },
      }),
      this.settings.get(),
    ]);
    const delivery = deliveryFor(conversation.control, conversation.botLevelOverride ?? settings.botLevel);
    if (delivery === 'none') return { ran: false, reason: 'not_bot' };
    const at = nextBotTime(now, botSchedule(settings));
    const window = conversation.whatsappWindowExpiresAt;
    // BC-078: by the bot's hours WhatsApp no longer lets it write: staff are told now, while they still can answer.
    if (windowClosesFirst({ now, botBack: at, window })) {
      if (!(await this.isUnanswered(conversationId))) return { ran: false, reason: 'nothing_to_read' };
      await this.escalations.windowCloses(conversationId, { window: window!, botBack: at > now ? at : null, timeZone: settings.timezone });
      return { ran: false, reason: 'window_closed' };
    }
    if (at > now) return { ran: false, reason: 'outside_hours', at };
    if (await this.escalations.flooded(conversationId, now)) return { ran: false, reason: 'flood' };
    // The customer sees "typing" only when the bot is in its hours and in charge: a typing sign with no answer is worse than none.
    await opts.onStart?.();

    await this.transcriber.transcribePending(conversationId);
    // In the order they reached the server, not by Meta's whole-second timestamps (B-59).
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'desc' }, { timestamp: 'desc' }],
      take: RECENT_MESSAGES,
      select: { id: true, direction: true, type: true, body: true, transcript: true, senderType: true, whatsappMessageId: true, timestamp: true, createdAt: true, platformKind: true, forwarded: true, replyToWamid: true, answered: { select: { id: true } }, senderStaff: { select: { name: true } } },
    });
    // Staff notes are not part of the conversation the bot reads.
    // A voice note reads as its transcript (BC-070).
    const recent = rows.filter((m) => !isStaffNote(m.whatsappMessageId)).map((m) => ({ ...m, body: readableBody(m) })).reverse();
    // The latest message a turn read, by its place in the conversation (B-15).
    const read = await this.prisma.botTurn.findMany({ where: { conversationId, messageId: { in: recent.map((m) => m.id) }, id: { notIn: opts.unanswered ?? [] } }, select: { messageId: true } });
    const readIds = new Set(read.map((r) => r.messageId));
    const lastReadId = recent.findLast((m) => readIds.has(m.id))?.id ?? null;
    const unanswered = pendingCustomerText(recent, lastReadId);
    const settled = unanswered || !opts.pickUp ? null : staffStretch(recent, lastReadId);
    const pending = unanswered ?? settled;
    if (!pending) return opts.pickUp ? this.pickUp(conversationId, conversation, delivery, conversation.language) : { ran: false, reason: 'nothing_to_read' };
    // B-58: the conversation's language follows the customer's messages (staff can set it too).
    const told = pending.text ? toldLanguage([pending.text]) : null;
    if (told && told !== conversation.language) await this.control.setLanguage(conversationId, told, conversation.language);
    const language = told ?? conversation.language;
    // B-01: only voice notes, and none could be heard: the customer is asked to write, never left unanswered.
    if (!pending.text && !pending.mediaIds.length && pending.unheard) {
      await this.send(conversationId, conversation.customer.phone, VOICE_UNHEARD);
      return { ran: true, delivery: 'send' };
    }
    // BC-077: only what WhatsApp does not let the bot read (an edit, a poll): it asks for words.
    if (!settled && !pending.text && !pending.mediaIds.length && !pending.unheard) {
      await this.send(conversationId, conversation.customer.phone, unreadableReply(pending.unreadable));
      return { ran: true, delivery: 'send' };
    }
    // BC-185: the welcome is said once in a conversation. A full window may hide an older reply, so it is no opening.
    const opening = rows.length < RECENT_MESSAGES && !recent.some((m) => m.direction === 'outbound');
    const lastBot = [...recent].reverse().find((m) => m.direction === 'outbound' && m.senderType === 'ai_bot')?.body ?? null;
    const lines = recent
      .map((m) => ({ ...m, text: lineText(m) }))
      .filter((m) => m.text)
      .map((m) => {
        const from = m.direction === 'inbound' ? ('customer' as const) : m.senderType === 'ai_bot' ? ('bot' as const) : ('staff' as const);
        // BC-087: staff answered a question the bot passed on; the bot stays in charge and reads it as such.
        const aside = from === 'staff' && Boolean(m.answered);
        return { id: m.id, from, at: m.timestamp, text: aside ? `${ANSWER_MARK} ${m.text}` : m.text, ...(aside ? { aside } : {}), ...(m.senderStaff ? { staffName: m.senderStaff.name } : {}) };
      });
    // The interpreter reads the conversation before the new message; the phraser reads it with the message.
    const earlier = lines.filter((l) => !pending.ids.includes(l.id)).slice(-HISTORY_MESSAGES);
    // BC-078: a reply that quotes an older message is read against it, not against the bot's last line.
    const quoted = quotedLine(recent, pending.ids, earlier);
    const line = ({ from, text, ...l }: { from: 'customer' | 'bot' | 'staff'; text: string; at?: Date; aside?: boolean; staffName?: string }) => ({ from, text, ...(l.at ? { at: l.at } : {}), ...(l.aside ? { aside: true } : {}), ...(l.staffName ? { staffName: l.staffName } : {}) });
    const before = [...earlier, ...(quoted ? [quoted] : [])].map(line);
    const history = lines.slice(-HISTORY_MESSAGES).map(line);
    // BC-084: staff wrote since the last message a bot turn read: that stretch of the conversation is read for what it settled.
    const lastRead = lines.findLastIndex((l) => readIds.has(l.id));
    const since = lines.slice(lastRead + 1).map(line);
    const sinceStaff = since.some((l) => l.from === 'staff' && !l.aside) ? { sinceStaff: since } : {};

    // B-18: "מחר" written at night is the day after the night, though the bot answers in the morning (Meta's time of sending).
    const saidAt = saidAtOf(recent, pending.ids) ?? now;
    // A message that arrives while the turn runs restarts it (at most MAX_TURN_RESTARTS times per burst), so the bot never answers
    // from stale context: before anything is saved the turn just starts over; once saved, only the reply is thrown away.
    const readUntil = recent.find((m) => m.id === pending.lastId)?.createdAt ?? now;
    const canRestart = restarts < MAX_TURN_RESTARTS;
    const newerMessage = () => this.hasNewerMessage(conversationId, pending.ids, readUntil);
    const restart = (unanswered: string[] = []) => this.run(conversationId, new Date(), { ...opts, restarts: restarts + 1, unanswered: [...(opts.unanswered ?? []), ...unanswered] });
    // BC-091: a simulated customer is answered only while a test run is open; after a stop the bot says nothing more.
    const { phone } = conversation.customer;
    const over = async (): Promise<RunOutcome> => {
      await this.prisma.$transaction((tx) => this.log.endUnfinished(tx, conversationId));
      return { ran: false, reason: 'simulation_over' };
    };
    let turn: TurnResult;
    try {
      const handled = await this.simulationRuns.pay(phone, () => {
        const message = { conversationId, messageId: pending.lastId, text: pending.text, history: before, now, saidAt, language, mediaIds: pending.mediaIds, ...sinceStaff, ...(canRestart ? { superseded: newerMessage } : {}) };
        return settled ? this.turns.pickUp(message) : this.turns.handle(message);
      });
      if (handled.over) return over();
      if (!handled.value) return this.pickUp(conversationId, conversation, delivery, conversation.language);
      turn = handled.value;
    } catch (error) {
      if (error instanceof TurnSupersededError) return restart();
      throw error;
    }
    // BC-103: where the customer says they found the studio is kept for the analytics; a failure never costs the reply.
    if (turn.reading?.source) await this.intake.learnSource(conversation.customerId, turn.reading.source).catch((e: unknown) => this.logger.warn(`source not saved: ${String(e)}`));
    const worded = await this.simulationRuns.pay(phone, () => this.responder.compose(turn, conversation.customer.name || null, { firstReply: opening, previous: lastBot, conversationId, history, language, textOnly: delivery === 'draft' }));
    if (worded.over) return over();
    const composed = worded.value;
    // Second gate: what the turn decided is saved and stays, the reply that ignores the new message is not sent (nor kept as a draft).
    if (canRestart && (await newerMessage())) {
      await this.prisma.$transaction(async (tx) => {
        await this.log.end(tx, turn.turnId, { outcome: 'superseded', replyText: composed.text ?? null });
        for (const s of turn.steps) if (s.effects.includes('ask_missing_details')) await this.turns.unsaid(tx, s.id);
      });
      // BC-189: a turn that only answered moved nothing, so its message is read again with the new one and still gets its answer.
      const onlyAnswered = turn.decision.do === 'reply' && !turn.steps.length && !pending.mediaIds.length;
      return restart(onlyAnswered ? [turn.turnId] : []);
    }
    // Never silent: a turn with nothing to say goes to staff with the fallback.
    const reply = composed.text || turn.decision.do === 'handoff' ? composed : { ...composed, text: GUARD_FALLBACK, messages: [GUARD_FALLBACK], needsStaff: true };
    // B-24: a cancel or move too close to the appointment is told "the studio will get back to you": staff take it.
    const closeCall = turn.steps.some((s) => s.entity === 'appointments' && s.effects.includes('hand_to_staff'));
    const handedOff = turn.decision.do === 'handoff' || reply.needsStaff || Boolean(reply.staffQuestion) || closeCall;
    if (closeCall) {
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'customer_asked_for_human', 'הלקוח ביקש לבטל או להזיז תור קרוב מדי. הבוט אמר לו שהסטודיו יחזור אליו.'));
      await this.notifications
        .create({ title: 'ביטול או הזזה קרוב לתור', message: `${conversation.customer.name || 'לקוח'} ביקש לבטל או להזיז תור קרוב. הבוט אמר שהסטודיו יחזור אליו.`, type: 'warning', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`close-call notice failed: ${String(e)}`));
    }
    // BC-102: an abusive message puts the customer on the studio's blacklist; staff are told and can take the mark off.
    if (turn.decision.do === 'handoff' && turn.decision.reason === 'offensive') await this.blacklist.markByBot(conversation.customerId, pending.text);
    // "I'll check and get back to you" is a promise only staff can keep: they take the conversation (Roee, 2026-12-14),
    // unless the question is parked for them while the bot carries on (BC-087). A medical question always goes to a person.
    if (reply.staffQuestion) await this.handToStaff(conversationId, conversation.customer.name, reply.staffQuestion, reply.medical ?? false);
    else if (reply.parked?.length)
      await this.park(conversationId, conversation.customerId, conversation.customer.name, reply.parked, { botTurnId: turn.turnId, messageId: pending.lastId, customerWords: pending.text });
    // BC-084: staff see what the bot took from the conversation they held, and can correct it.
    if (turn.caughtUp)
      await this.notifications
        .create({ title: 'הבוט קלט מהשיחה עם הצוות', message: `${conversation.customer.name || 'לקוח'}: ${caughtSummary(turn.caughtUp)}`, type: 'info', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`catch-up notice failed: ${String(e)}`));
    // D2, E6: "I paid" with no photo: staff are told to look, since the money may have come in another way.
    if (turn.decision.do === 'reply' && turn.decision.reply === 'payment_noted')
      await this.notifications
        .create({ title: 'לקוח אומר ששילם מקדמה', message: `${conversation.customer.name || 'לקוח'} כתב ששילם, בלי צילום. כדאי לבדוק אם הכסף הגיע.`, type: 'info', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`payment notice failed: ${String(e)}`));
    // BC-199: staff asked, through the bot, whether the new artist suits the customer: a yes is theirs to know. A no hands the conversation over.
    if (turn.decision.do === 'artist_change_ok')
      await this.notifications
        .create({ title: 'הלקוח אישר את המקעקע החדש', message: `${conversation.customer.name || 'לקוח'} כתב שהחלפת המקעקע בתור בסדר מבחינתו.`, type: 'success', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`artist change notice failed: ${String(e)}`));
    // "I passed it to the team": with nothing open to check it against, staff take the conversation.
    if (turn.decision.do === 'reply' && turn.decision.reply === 'payment_noted')
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query', 'הלקוח כתב ששילם בלי צילום. הבוט אמר שהעביר לצוות, וצריך לבדוק אם הכסף הגיע.'));
    // X7: a blocked text goes out as the fallback, and the conversation goes to staff.
    if (reply.needsStaff && turn.decision.do !== 'handoff')
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query', 'הנוסח של הבוט נחסם ונשלח ללקוח נוסח כללי. צריך לענות לו.'));

    if (!reply.text) {
      await this.prisma.$transaction((tx) => this.log.end(tx, turn.turnId, { outcome: handedOff ? 'handed_off' : 'silent' }));
      return { ran: true, delivery };
    }
    // C8: at supervised the model's wording waits for staff, also when the turn hands over (B-29); studio texts and
    // lists go out by themselves.
    if (delivery === 'draft' && reply.phrased) {
      // Staff send, edit or drop the draft (stage 6); the outcome is written then.
      await this.prisma.$transaction((tx) => this.log.draft(tx, turn.turnId, reply.text!));
      await this.notifications
        .create({ title: 'טיוטה של הבוט מחכה לאישור', message: `תשובה ל${conversation.customer.name || 'לקוח'} מחכה שתשלחו, תערכו או תמחקו.`, type: 'info', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`draft notice failed: ${String(e)}`));
      return { ran: true, delivery };
    }
    // B-31: staff wrote, or took the conversation, while the turn ran: the bot's reply is not sent over them.
    if (await this.overtaken(conversationId, now, handedOff)) {
      await this.prisma.$transaction((tx) => this.log.end(tx, turn.turnId, { outcome: 'silent', replyText: reply.text }));
      return { ran: true, delivery };
    }
    for (const message of reply.messages) await this.send(conversationId, conversation.customer.phone, message);
    await this.rich.send(conversationId, reply.rich);
    await this.prisma.$transaction((tx) => this.log.end(tx, turn.turnId, { outcome: handedOff ? 'handed_off' : 'sent', replyText: reply.text }));
    return { ran: true, delivery: 'send' };
  }

  /**
   * A turn that threw: the customer is told someone will answer, and the conversation goes to staff, so
   * the message is not left unanswered. Itself never throws.
   */
  async fail(conversationId: string, explanation = 'שגיאה בעיבוד ההודעה של הלקוח. נשלחה לו הודעה כללית, וצריך לענות לו.'): Promise<void> {
    try {
      // The turn that threw (or was cut) is closed, so a later boot does not take it for one cut by a restart.
      await this.prisma.$transaction((tx) => this.log.endUnfinished(tx, conversationId));
      const conversation = await this.prisma.conversation.findUniqueOrThrow({
        where: { id: conversationId },
        select: { control: true, customer: { select: { phone: true } } },
      });
      if (conversation.control !== 'bot') return;
      await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query', explanation));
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
      // A reaction is no message to answer (B-94).
      select: { id: true, messages: { where: { type: { not: 'reaction' } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, direction: true } } },
      take: UNANSWERED_MAX,
    });
    const last = rows.flatMap((r) => (r.messages[0]?.direction === 'inbound' ? [{ conversationId: r.id, messageId: r.messages[0].id }] : []));
    if (!last.length) return [];
    const turned = await this.prisma.botTurn.findMany({ where: { messageId: { in: last.map((l) => l.messageId) } }, select: { messageId: true } });
    const done = new Set(turned.map((t) => t.messageId));
    return last.filter((l) => !done.has(l.messageId)).map((l) => l.conversationId);
  }

  /** Whether the conversation's last message is the customer's and no turn has read it (so a waiting quiet time still has work). */
  async isUnanswered(conversationId: string): Promise<boolean> {
    const last = await this.prisma.message.findFirst({ where: { conversationId, type: { not: 'reaction' } }, orderBy: { createdAt: 'desc' }, select: { id: true, direction: true } });
    if (last?.direction !== 'inbound') return false;
    return (await this.prisma.botTurn.count({ where: { messageId: last.id } })) === 0;
  }

  private async pickUp(
    conversationId: string,
    conversation: { botQuestion: unknown; customer: { name: string | null; phone: string } },
    delivery: 'send' | 'draft',
    language: BotLanguage,
  ): Promise<RunOutcome> {
    const question = readBotQuestion(conversation.botQuestion);
    const turn = { decision: { do: 'external' as const }, steps: [], slot: null, question, faqAnswer: null, reading: null };
    const worded = await this.simulationRuns.pay(conversation.customer.phone, () => this.responder.compose(turn, conversation.customer.name || null, { conversationId, pickUp: true, language, textOnly: delivery === 'draft' }));
    if (worded.over) return { ran: false, reason: 'simulation_over' };
    const reply = worded.value;
    // BC-180: staff asked the bot to go on; when it writes nothing they are told, never left waiting for it.
    if (!reply.text || reply.needsStaff || (delivery === 'draft' && reply.phrased)) {
      await this.notifications
        .create({ title: 'הבוט לא כתב ללקוח', message: `השיחה עם ${conversation.customer.name || 'לקוח'} חזרה לבוט, אבל אין לו מה להמשיך בה כרגע. הוא יענה כשהלקוח יכתוב, ואפשר גם לכתוב ללקוח מה הצעד הבא.`, type: 'info', link: conversationLink(conversationId) })
        .catch((e: unknown) => this.logger.warn(`silent hand-back notice failed: ${String(e)}`));
      return { ran: false, reason: 'nothing_to_read' };
    }
    for (const message of reply.messages) await this.send(conversationId, conversation.customer.phone, message);
    await this.rich.send(conversationId, reply.rich);
    return { ran: true, delivery: 'send' };
  }

  /** A customer message written after the ones this turn read, other than a bare thank-you, reaction or emoji. */
  private async hasNewerMessage(conversationId: string, readIds: readonly string[], since: Date): Promise<boolean> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, direction: 'inbound', id: { notIn: [...readIds] }, createdAt: { gt: since } },
      select: { type: true, body: true },
    });
    return rows.some((m) => !isAcknowledgement(m));
  }

  private async overtaken(conversationId: string, since: Date, handedOff: boolean): Promise<boolean> {
    const [staffWrote, c] = await Promise.all([
      // An answer to a parked question is not staff taking over (BC-087).
      this.prisma.message.count({ where: { conversationId, direction: 'outbound', senderType: 'staff', createdAt: { gte: since }, answered: { is: null }, NOT: { whatsappMessageId: { startsWith: STAFF_NOTE_PREFIX } } } }),
      this.prisma.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { control: true } }),
    ]);
    return staffWrote > 0 || (!handedOff && c.control !== 'bot');
  }

  private async handToStaff(conversationId: string, name: string | null, question: string, medical: boolean): Promise<void> {
    const [reason, details] = medical ? [HANDOFF_REASON.medical, `${HANDOFF_DETAILS.medical} השאלה: ${question}`] : ['unhandled_query', question];
    await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, reason, details));
    await this.askStaff(conversationId, name, question);
  }

  /**
   * BC-087: the questions wait for staff and the bot keeps the conversation. The engine tells staff and starts the
   * reminders. If they cannot be saved the promise is still kept the old way: staff take the conversation.
   */
  private async park(conversationId: string, customerId: string, name: string | null, marks: readonly ParkedAsk[], from: { botTurnId: string; messageId: string; customerWords: string }): Promise<void> {
    try {
      const open = await this.prisma.bookingRequest.findFirst({ where: { conversationId, state: { notIn: [...bookingRequestMachine.final] } }, orderBy: { updatedAt: 'desc' }, select: { id: true } });
      await this.engine.run(async (tx, steps) => {
        for (const m of marks)
          await this.engine.parkQuestion(tx, steps, { conversationId, customerId, topic: m.topic, question: m.question, customerWords: from.customerWords || null, bookingRequestId: open?.id ?? null, botTurnId: from.botTurnId, messageId: from.messageId });
      });
    } catch (error) {
      this.logger.error(`parking failed conv=${conversationId}: staff take the conversation`, error);
      await this.handToStaff(conversationId, name, marks.map((m) => m.question).join(' / '), false);
    }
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
