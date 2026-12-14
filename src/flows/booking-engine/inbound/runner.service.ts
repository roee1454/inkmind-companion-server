import { Injectable, Logger } from '@nestjs/common';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { botSchedule, nextBotTime } from '../../../domain/settings/bot/bot-hours.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { ResponderService } from '../reply/responder.service.js';
import { TurnService } from '../turn/turn.service.js';
import { deliveryFor, pendingCustomerText } from './inbound.rules.js';

/** How far back the customer's unanswered messages are looked for. */
const RECENT_MESSAGES = 30;

export type RunOutcome = { ran: false; reason: 'not_bot' | 'nothing_to_read' } | { ran: false; reason: 'outside_hours'; at: Date } | { ran: true; delivery: 'send' | 'draft' };

/**
 * A customer turn end to end when `Settings.botEngine` is `machines`: who answers, the bot's hours, the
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

    const recent = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { timestamp: 'desc' },
      take: RECENT_MESSAGES,
      select: { id: true, direction: true, type: true, body: true, senderType: true },
    });
    recent.reverse();
    const pending = pendingCustomerText(recent);
    if (!pending) return { ran: false, reason: 'nothing_to_read' };
    const lastBot = [...recent].reverse().find((m) => m.direction === 'outbound' && m.senderType === 'ai_bot')?.body ?? null;

    const turn = await this.turns.handle({ conversationId, messageId: pending.lastId, text: pending.text, lastBotMessage: lastBot, now, mediaIds: pending.mediaIds });
    const reply = await this.responder.compose(turn, conversation.customer.name || null, { firstReply: lastBot === null, previous: lastBot });
    const handedOff = turn.decision.do === 'handoff' || reply.needsStaff;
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
