import { Injectable, Logger } from '@nestjs/common';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { TurnRegistry } from '../../../domain/conversations/turns/registry.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { estimateCostUsd } from '../../../integrations/anthropic/pricing.rules.js';
import { BotRouter } from '../routing/router.service.js';
import { BotGeneration } from '../generation/generation.service.js';
import {
  cleanBotPunctuation,
  findOutboundLeak,
} from '../generation/reply.rules.js';
import { BotTurnDelivery } from '../delivery/turn-delivery.service.js';
import { BotTurnLoader } from './turn.loader.js';
import { buildTurnPrompt } from './turn-prompt.rules.js';
import {
  BOT_TURN_STATUSES,
  isolateBookingSession,
  isRepeatedTurn,
  latestInboundId,
  shouldAcknowledgeWaiting,
} from './turn.rules.js';
import type { Message } from '../../../generated/prisma/client.js';
import {
  BotToolsService,
  type BotToolsContext,
} from '../generation/tools.service.js';
import {
  Escalator,
  classifyBotTurnError,
} from '../delivery/escalator.service.js';
import { toConversationFacts } from '../generation/fact-guards.rules.js';
import {
  DETERMINISTIC_TEMPLATES,
  detectCustomerLanguage,
} from '../../../domain/whatsapp/customer-text.rules.js';
import type { CustomerLanguage } from '../../../domain/whatsapp/customer-text.rules.js';
import {
  claimsDepositVerdict,
  evaluateRail,
  stripPhantomPhotoThanks,
} from '../rails/rails.rules.js';
import { ProjectPromptContextLoader } from './project-prompt-context.loader.js';

/**
 * One bot turn: loads the conversation, builds the prompt, lets the model call tools, and sends the
 * reply. A failure hands the conversation to staff.
 */
@Injectable()
export class BotTurnService {
  private readonly logger = new Logger(BotTurnService.name);

  constructor(
    private readonly loader: BotTurnLoader,
    private readonly projectContext: ProjectPromptContextLoader,
    private readonly tools: BotToolsService,
    private readonly generation: BotGeneration,
    private readonly router: BotRouter,
    private readonly delivery: BotTurnDelivery,
    private readonly escalator: Escalator,
    private readonly registry: TurnRegistry,
    private readonly conversations: ConversationsService,
    private readonly gateway: WhatsAppGateway,
  ) {}

  /** The conversation waits for staff and the customer wrote again: tell them it arrived, once. */
  private async acknowledgeWaiting(input: {
    conversationId: string;
    phone: string;
    messages: Message[];
  }): Promise<void> {
    const { conversationId, phone, messages } = input;
    const language = detectCustomerLanguage(
      messages
        .filter((m) => m.direction === 'inbound' && m.type === 'text')
        .slice(-3)
        .map((m) => m.body ?? ''),
    );
    const texts = (['he', 'en'] as const).map((l) =>
      DETERMINISTIC_TEMPLATES.waitingForStaff(l),
    );
    if (!shouldAcknowledgeWaiting(messages, texts)) return;
    await this.delivery.sendNotice({
      conversationId,
      to: phone,
      text: DETERMINISTIC_TEMPLATES.waitingForStaff(language),
      waClient: this.gateway.isConfigured() ? this.gateway.client() : undefined,
    });
  }

  async run(
    conversationId: string,
    customerId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    // A fresh controller lets a new inbound message cancel this turn mid-flight.
    const controller = this.registry.register(conversationId);
    const t0 = Date.now();
    let languageForError: CustomerLanguage = 'he';
    let customerPhoneForError: string | undefined;
    try {
      const data = await this.loader.load(conversationId, customerId);
      const tLoaded = Date.now();
      const { settings, conversation, customer } = data;
      customerPhoneForError = customer.phone || undefined;

      if (!settings.aiEngine.enabled) return;
      if (!BOT_TURN_STATUSES.has(conversation.status)) {
        if (conversation.status === 'escalated')
          await this.acknowledgeWaiting({
            conversationId,
            phone: customer.phone,
            messages: data.messages,
          });
        return;
      }

      const messages = isolateBookingSession(
        data.messages,
        conversation.bookingSessionStartedAt,
      );
      const answered = latestInboundId(messages);
      if (isRepeatedTurn(conversation, answered, options.force)) {
        this.logger.log(
          `inbound message ${answered} already processed; skipping redundant turn`,
        );
        return;
      }

      const now = new Date();
      const prompt = buildTurnPrompt({
        settings,
        conversation,
        customer,
        messages,
        activeAppointments: data.activeAppointments,
        pastInfo: data.pastInfo,
        artists: data.artists,
        faqs: data.faqs,
        projectContext: await this.projectContext.load(
          conversation.activeProjectId,
          now,
        ),
        now,
      });

      const customerLanguage = detectCustomerLanguage(
        messages
          .filter((m) => m.direction === 'inbound' && m.type === 'text')
          .slice(-3)
          .map((m) => m.body ?? ''),
      );
      languageForError = customerLanguage;

      // Cases the model never decides (an infection, a receipt, work that needs a consultation): a fixed
      // message and a handoff, in code (rails/rails.rules.ts).
      const rail = evaluateRail({ state: prompt.state, messages });
      if (rail && conversation.status === 'bot_active') {
        await this.escalator.escalate(
          conversationId,
          rail.reason,
          rail.title,
          rail.details,
        );
        await this.delivery.sendNotice({
          conversationId,
          to: customer.phone,
          text: rail.text(customerLanguage),
          waClient: this.gateway.isConfigured()
            ? this.gateway.client()
            : undefined,
        });
        this.logger.log(`rail=${rail.kind} conv=${conversationId}`);
        if (answered)
          await this.conversations
            .markProcessed(conversationId, answered)
            .catch(() => null);
        return;
      }
      const toolsCtx: BotToolsContext = {
        conversationId,
        customerId,
        customerLanguage,
        runtimeConfig: settings,
        conversationState: prompt.state,
        conversationStatus: conversation.status,
        staffCallReason: conversation.staffCallReason || null,
        waClient: this.gateway.isConfigured()
          ? this.gateway.client()
          : undefined,
        customerPhone: customer.phone || undefined,
      };
      // A greeting or a plain question goes to the cheap model; anything about a booking, money or a mood to the strong one.
      const decision = await this.router.route(
        {
          state: prompt.state,
          messages,
          hasStaffInstruction: Boolean(prompt.activeStaffInstruction),
          escalated: conversation.status === 'escalated',
        },
        controller.signal,
      );
      const result = await this.generation.generate({
        model: decision.model,
        prompt,
        tools: this.tools.build(toolsCtx),
        toolsCtx,
        facts: toConversationFacts(data.activeAppointments),
        signal: controller.signal,
      });

      const tGenerated = Date.now();
      this.logger.log(
        `agent-timing conv=${conversationId} state=${prompt.state} model=${decision.model} route=${decision.route}:${decision.reason} load=${tLoaded - t0}ms generate=${tGenerated - tLoaded}ms steps=${result.steps} in=${result.inputTokens ?? '?'} cached=${result.cacheReadTokens ?? '?'} written=${result.cacheWriteTokens ?? '?'} out=${result.outputTokens ?? '?'} perStep=${result.stepUsage} cost_usd=${((estimateCostUsd(decision.model, result) ?? 0) + decision.costUsd).toFixed(5)}`,
      );

      let replyText = cleanBotPunctuation(result.text);
      replyText = stripPhantomPhotoThanks(replyText, data.messages);
      // Only staff decide what happens to a deposit.
      if (claimsDepositVerdict(replyText)) {
        this.logger.warn(
          `deposit verdict held back conv=${conversationId}: ${replyText.slice(0, 200)}`,
        );
        replyText =
          DETERMINISTIC_TEMPLATES.depositDecisionByStaff(customerLanguage);
      }
      // Once send_message fired the customer already got content: no second reply.
      if (toolsCtx.didSendMessage) {
        replyText = '';
        if (answered) {
          await this.conversations
            .markProcessed(conversationId, answered)
            .catch(() => null);
        }
      }
      const leak = replyText ? findOutboundLeak(replyText) : null;
      if (leak) {
        // Never send it: the catch below hands the conversation to staff and tells the customer.
        throw new Error(
          `reply held back, it exposes internal text (${leak}): ${replyText.slice(0, 200)}`,
        );
      }
      if (!replyText) return; // a turn that only called a tool (call_staff, send_message) may have no reply

      const sent = await this.delivery.send({
        conversationId,
        to: customer.phone,
        text: replyText,
        answered,
        live: toolsCtx,
        waClient: toolsCtx.waClient,
        signal: controller.signal,
      });
      if (sent) {
        this.logger.log(
          `agent-timing conv=${conversationId} deliver=${Date.now() - tGenerated}ms total=${Date.now() - t0}ms`,
        );
      }
    } catch (error) {
      // A deliberate abort (a new message arrived mid-turn) is swallowed: the fresh turn the webhook
      // schedules will process the full context.
      if (controller.signal.aborted) {
        this.logger.log(
          `conv=${conversationId} turn aborted by new inbound message`,
        );
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      const { reason, title } = classifyBotTurnError(error);
      this.logger.error(
        `bot turn failed conv=${conversationId} reason=${reason}: ${message}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.escalator.escalate(
        conversationId,
        reason,
        title,
        `שגיאה בעיבוד הודעת הבוט: ${message}`,
      );
      // The customer must never be left without a reply, even when the model or the database failed.
      if (customerPhoneForError) {
        await this.delivery
          .sendNotice({
            conversationId,
            to: customerPhoneForError,
            text: DETERMINISTIC_TEMPLATES.botUnavailable(languageForError),
            waClient: this.gateway.isConfigured()
              ? this.gateway.client()
              : undefined,
          })
          .catch((sendError: unknown) =>
            this.logger.error(
              `fallback notice failed conv=${conversationId}: ${String(sendError)}`,
            ),
          );
      }
    } finally {
      this.registry.release(conversationId, controller);
    }
  }
}
