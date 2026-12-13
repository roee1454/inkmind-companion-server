import { Injectable, Logger } from '@nestjs/common';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { TurnRegistry } from '../../../domain/conversations/turns/registry.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { SYSTEM_AI_MODEL } from '../../../integrations/anthropic/defaults.js';
import { BotGeneration } from '../generation/generation.service.js';
import { cleanBotPunctuation } from '../generation/reply.rules.js';
import { BotTurnDelivery } from '../delivery/turn-delivery.service.js';
import { BotTurnLoader } from './turn.loader.js';
import { buildTurnPrompt } from './turn-prompt.rules.js';
import {
  BOT_TURN_STATUSES,
  isolateBookingSession,
  isRepeatedTurn,
  latestInboundId,
} from './turn.rules.js';
import {
  BotToolsService,
  type BotToolsContext,
} from '../generation/tools.service.js';
import {
  Escalator,
  classifyBotTurnError,
} from '../delivery/escalator.service.js';
import { toConversationFacts } from '../generation/fact-guards.rules.js';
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
    private readonly delivery: BotTurnDelivery,
    private readonly escalator: Escalator,
    private readonly registry: TurnRegistry,
    private readonly conversations: ConversationsService,
    private readonly gateway: WhatsAppGateway,
  ) {}

  async run(
    conversationId: string,
    customerId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    // A fresh controller lets a new inbound message cancel this turn mid-flight.
    const controller = this.registry.register(conversationId);
    const t0 = Date.now();
    try {
      const data = await this.loader.load(conversationId, customerId);
      const tLoaded = Date.now();
      const { settings, conversation, customer } = data;

      if (!settings.aiEngine.enabled) return;
      if (!BOT_TURN_STATUSES.has(conversation.status)) return;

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
        projectContext: await this.projectContext.load(
          conversation.activeProjectId,
          now,
        ),
        now,
      });

      const toolsCtx: BotToolsContext = {
        conversationId,
        customerId,
        runtimeConfig: settings,
        conversationState: prompt.state,
        conversationStatus: conversation.status,
        staffCallReason: conversation.staffCallReason || null,
        waClient: this.gateway.isConfigured()
          ? this.gateway.client()
          : undefined,
        customerPhone: customer.phone || undefined,
      };
      const result = await this.generation.generate({
        prompt,
        tools: this.tools.build(toolsCtx),
        toolsCtx,
        facts: toConversationFacts(data.activeAppointments),
        signal: controller.signal,
      });

      const tGenerated = Date.now();
      this.logger.log(
        `agent-timing conv=${conversationId} state=${prompt.state} model=${SYSTEM_AI_MODEL} load=${tLoaded - t0}ms generate=${tGenerated - tLoaded}ms steps=${result.steps} in=${result.inputTokens ?? '?'} cached=${result.cachedInputTokens ?? '?'} out=${result.outputTokens ?? '?'}`,
      );

      let replyText = cleanBotPunctuation(result.text);
      // Once send_message fired the customer already got content: no second reply.
      if (toolsCtx.didSendMessage) {
        replyText = '';
        if (answered) {
          await this.conversations
            .markProcessed(conversationId, answered)
            .catch(() => null);
        }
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
      await this.escalator.escalate(
        conversationId,
        reason,
        title,
        `שגיאה בעיבוד הודעת הבוט: ${message}`,
      );
    } finally {
      this.registry.release(conversationId, controller);
    }
  }
}
