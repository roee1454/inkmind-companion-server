import { type BeforeApplicationShutdown, Injectable, Logger, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../platform/config/env.schema.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { EngineEscalations } from './escalation.service.js';
import { EngineTurnRunner } from './runner.service.js';
import { TimerScheduler } from '../timers/scheduler.service.js';
import { StaffHoldAck } from './hold-ack.service.js';

/** The customer has stopped writing for this long: their messages are read as one (X3). */
export const ENGINE_DEBOUNCE_MS = 10_000;
/** A turn (transcription, two model calls, the calendar) gives up waiting after this long; the lock still holds until it ends (B-31). */
const TURN_TIMEOUT_MS = 180_000;
/** After boot, unanswered messages are picked up once the app is serving. */
const BOOT_SWEEP_MS = 15_000;
/**
 * On shutdown (a deploy) the turns already running get this long to send their reply; Docker kills the process after
 * 10 seconds. A turn still running then is found by the next boot (BC-078).
 */
const SHUTDOWN_GRACE_MS = 8_000;
const INTERRUPTED_EXPLANATION = 'השרת הופעל מחדש באמצע תשובה של הבוט, והלקוח לא קיבל אותה. נשלחה לו הודעה כללית, וצריך לענות לו.';

/**
 * Starts the engine's turns. Every new message restarts the wait; meanwhile the app shows "waiting for
 * more messages" (`botTurnPhase = cooldown`), and the customer sees "typing" only once the turn runs.
 * Outside the bot's hours the turn waits for them (X4). The wait is in memory: after a restart, recent
 * customer messages with no turn are answered (live test 2026-12-14, root cause 3).
 */
@Injectable()
export class EngineTurnTrigger implements OnModuleInit, OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(EngineTurnTrigger.name);
  /** The customer's latest message per conversation, for the typing indicator. */
  private readonly lastWamid = new Map<string, string>();
  private readonly running = new Set<Promise<void>>();
  private readonly bootAt = new Date();

  constructor(
    private readonly bus: EventBus,
    private readonly scheduler: BotTurnScheduler,
    private readonly runner: EngineTurnRunner,
    private readonly conversations: ConversationsService,
    private readonly gateway: WhatsAppGateway,
    private readonly config: ConfigService<Env, true>,
    private readonly timers: TimerScheduler,
    private readonly escalations: EngineEscalations,
    private readonly holdAck: StaffHoldAck,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    setTimeout(() => void this.sweep(), BOOT_SWEEP_MS).unref();
  }

  /** Lets the turns that are running finish their reply before the process exits. */
  async beforeApplicationShutdown(): Promise<void> {
    if (!this.running.size) return;
    this.logger.log(`waiting for ${this.running.size} running turn(s) before shutdown`);
    await Promise.race([Promise.allSettled(this.running), new Promise((resolve) => setTimeout(resolve, SHUTDOWN_GRACE_MS).unref())]);
  }

  /** Answers, one by one, what the customer wrote while the server was down or restarting. */
  async sweep(): Promise<void> {
    try {
      // First the turns a restart cut after they were saved: their customers get the fallback and staff take over.
      for (const id of await this.escalations.cutByRestart(this.bootAt)) {
        this.logger.warn(`turn cut by a restart conv=${id}: handed to staff`);
        await conversationLock.runExclusive(id, () => this.runner.fail(id, INTERRUPTED_EXPLANATION), TURN_TIMEOUT_MS);
      }
      const ids = await this.runner.unanswered();
      if (ids.length) this.logger.log(`answering ${ids.length} conversation(s) left unanswered by a restart`);
      for (const id of ids) await this.runNow(id);
    } catch (error) {
      this.logger.error('boot sweep failed', error);
    }
  }

  onModuleInit(): void {
    this.bus.on('message.received', (message) => this.onMessage(message));
    // C4, C5: given back to the bot, it answers what the customer left unanswered, or goes on from what staff settled (BC-180).
    this.bus.on('bot.turn-requested', ({ conversationId }) => this.runNow(conversationId, { pickUp: true }));
  }

  private async onMessage(message: { conversationId: string; wamid: string; botShouldAnswer: boolean }): Promise<void> {
    const { conversationId } = message;
    // B-87: with staff holding the conversation, a new customer message starts the staff reminder again.
    if (!message.botShouldAnswer) {
      // BC-088: the customer hears that staff have the message, under the lock so two quick messages send it once.
      await conversationLock
        .runExclusive(conversationId, () => this.holdAck.customerWrote(conversationId), TURN_TIMEOUT_MS)
        .catch((error: unknown) => this.logger.warn(`staff hold ack not sent: ${String(error)}`));
      return this.timers.remindStaff(conversationId).catch((error: unknown) => this.logger.warn(`staff reminder not set: ${String(error)}`));
    }
    this.lastWamid.set(conversationId, message.wamid);
    this.scheduler.schedule(conversationId, ENGINE_DEBOUNCE_MS, () => void this.runNow(conversationId));
    await this.setPhase(conversationId, 'cooldown');
  }

  runNow(conversationId: string, opts: { pickUp?: boolean } = {}): Promise<void> {
    const turn = this.runTurn(conversationId, opts);
    this.running.add(turn);
    return turn.finally(() => this.running.delete(turn));
  }

  private async runTurn(conversationId: string, opts: { pickUp?: boolean }): Promise<void> {
    try {
      const outcome = await conversationLock.runExclusive(
        conversationId,
        async () => {
          return this.runner.run(conversationId, new Date(), { ...opts, onStart: () => this.typing(conversationId) });
        },
        TURN_TIMEOUT_MS,
      );
      if (!outcome.ran && outcome.reason === 'outside_hours')
        this.scheduler.schedule(conversationId, outcome.at.getTime() - Date.now(), () => void this.runNow(conversationId, opts));
    } catch (error) {
      this.logger.error(`engine turn failed conv=${conversationId}`, error);
      await this.runner.fail(conversationId);
    } finally {
      // A message that came in during the turn waits for its quiet time, unless the turn already answered it (a restart read it).
      if (this.scheduler.has(conversationId) && !(await this.runner.isUnanswered(conversationId).catch(() => true))) this.scheduler.cancel(conversationId);
      await this.setPhase(conversationId, this.scheduler.has(conversationId) ? 'cooldown' : null);
    }
  }

  private async typing(conversationId: string): Promise<void> {
    // Kept until a turn really starts: a message that waited for the bot's hours still gets its sign then.
    const wamid = this.lastWamid.get(conversationId);
    if (!wamid) return;
    this.lastWamid.delete(conversationId);
    await this.setPhase(conversationId, 'typing');
    if (!this.gateway.isConfigured()) return;
    await this.gateway
      .client()
      .sendTypingIndicator(wamid)
      .catch((error: unknown) => this.logger.warn(`typing indicator failed: ${String(error)}`));
  }

  private setPhase(id: string, phase: 'cooldown' | 'typing' | null) {
    return this.conversations.setBotTurnPhase(id, phase).catch(() => null);
  }
}
