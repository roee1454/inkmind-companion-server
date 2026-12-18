import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { FLOOD_TURNS, FLOOD_WINDOW_MS, windowHandoff } from './inbound.rules.js';

/** At boot, a turn this recent that never ended was cut by the restart (a deploy between saving the turn and its reply). */
const INTERRUPTED_MS = 30 * 60_000;

/**
 * The cases where the bot cannot answer and staff must (BC-078): its reply never reached the customer, WhatsApp's
 * 24-hour window closes before the bot's hours return, or a conversation runs far more turns than a person writes. The
 * conversation goes to staff with the reason, and the engine's notice tells them; the customer is sent nothing more.
 */
@Injectable()
export class EngineEscalations implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly log: BotTurnLogService,
  ) {}

  onModuleInit(): void {
    this.bus.on('message.delivery-failed', ({ conversationId, explanation }) => this.toStaff(conversationId, explanation).then(() => undefined));
  }

  /** Hands a conversation the bot holds to staff, saying why. False when the bot does not hold it. */
  async toStaff(conversationId: string, explanation: string): Promise<boolean> {
    const c = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { control: true } });
    if (c?.control !== 'bot') return false;
    await this.engine.run((tx, steps) => this.engine.conversationControl(tx, steps, conversationId, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query', explanation));
    return true;
  }

  /** The bot comes back after WhatsApp's window closed: only staff (with a template) can still answer. */
  windowCloses(conversationId: string, input: { window: Date; botBack: Date | null; timeZone: string }): Promise<boolean> {
    return this.toStaff(conversationId, windowHandoff(input));
  }

  /** A runaway conversation (a looping auto-reply, a flood): staff take it before it costs more model calls. */
  async flooded(conversationId: string, now: Date): Promise<boolean> {
    const turns = await this.prisma.botTurn.count({ where: { conversationId, createdAt: { gte: new Date(now.getTime() - FLOOD_WINDOW_MS) } } });
    if (turns < FLOOD_TURNS) return false;
    return this.toStaff(conversationId, `הבוט ענה בשיחה הזו ${turns} פעמים בשעה האחרונה. זה יותר ממה שאדם כותב, אולי מענה אוטומטי או הצפה, אז השיחה עברה לצוות.`);
  }

  /**
   * BC-078: turns a restart cut between saving the turn and sending its reply. The customer was never answered, and what
   * the turn decided is already saved, so the turn is not run again: staff take the conversation, the customer is told.
   */
  async cutByRestart(bootAt: Date): Promise<string[]> {
    const rows = await this.log.unfinished(this.prisma, new Date(bootAt.getTime() - INTERRUPTED_MS), bootAt);
    const cut: string[] = [];
    for (const r of rows) {
      // Cut after its reply went out (before the log was closed): the customer was answered.
      const replied = await this.prisma.message.count({ where: { conversationId: r.conversationId, direction: 'outbound', senderType: 'ai_bot', createdAt: { gt: r.createdAt } } });
      if (replied) await this.prisma.$transaction((tx) => this.log.endUnfinished(tx, r.conversationId, 'sent'));
      else cut.push(r.conversationId);
    }
    return cut;
  }
}
