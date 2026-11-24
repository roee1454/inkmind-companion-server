import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { generateText, stepCountIs } from 'ai';
import { toYmd, minutesToTime } from '../../platform/common/time/date-utils.js';
import type { Message } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  applyAnthropicCaching,
  buildHistory,
  ensureTrailingUserMessage,
} from '../../integrations/ai/engine/history.js';
import {
  extractCleanStaffInstruction,
  isVerifiedStaffInstruction,
} from '../../domain/conversations/staff-instruction.rules.js';
import { cleanBotPunctuation } from '../../integrations/ai/engine/text-cleanup.js';
import {
  SYSTEM_AI_MAX_TOKENS,
  SYSTEM_AI_MODEL,
} from '../../integrations/anthropic/defaults.js';
import { buildGenerationParams } from '../../integrations/anthropic/generation-params.js';
import {
  buildDynamicSystemPrompt,
  buildStaticSystemPrompt,
  getAllowedToolNames,
} from '../../integrations/ai/prompts/index.js';
import { formatStudioPoliciesForPrompt } from '../../integrations/ai/studio-agent-config.js';
import {
  applyFactGuards,
  toConversationFacts,
} from '../../integrations/ai/tools/fact-guards.js';
import { conversationLock } from '../../platform/common/concurrency/keyed-lock.js';
import { toConversationState } from '../../domain/conversations/conversation-state.rules.js';
import { BotTurnRunner } from '../conversation-turns/bot-turn-runner.js';
import { MessagesService } from '../../domain/conversations/messages.service.js';
import { isHealthDeclarationValid } from '../../domain/customers/health-declaration.rules.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import { classifyBotTurnError } from './escalation.js';
import { Escalator } from './escalator.service.js';
import { ModelProvider } from '../../integrations/anthropic/model-provider.client.js';
import { ProjectPromptContextLoader } from './project-prompt-context.service.js';
import { StudioAgentConfigService } from './studio-agent-config.service.js';
import {
  BotToolsFactory,
  type BotToolsContext,
} from './tools/bot-tools.factory.js';
import { TurnRegistry } from '../../domain/conversations/turn-registry.service.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';

const HISTORY_MESSAGE_LIMIT = 35;
const MAX_TOOL_STEPS = 5;

/**
 * Conversation statuses the bot still turns for. `escalated` keeps a restricted tool set elsewhere (see
 * `getAllowedToolNames`); `staff_handling` and `closed` mean a human took over, so the bot stays silent.
 */
const BOT_TURN_STATUSES = new Set(['bot_active']);

/** A stored message in the shape the (copied) history code reads. */
const toHistoryRecord = (m: Message) => ({
  id: m.id,
  body: m.body ?? '',
  type: m.type,
  direction: m.direction,
  sender_type: m.senderType,
  whatsapp_message_id: m.whatsappMessageId,
  timestamp: m.timestamp.toISOString(),
});

/**
 * One bot turn: loads the conversation, builds the prompt, lets the model call tools, and sends the
 * reply. Ported from `run-bot-turn.server.ts` (`runBotTurnInner`).
 */
@Injectable()
export class BotTurnService extends BotTurnRunner implements OnModuleInit {
  private readonly logger = new Logger(BotTurnService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly studioConfig: StudioAgentConfigService,
    private readonly gateway: WhatsAppGateway,
    private readonly active: ActiveAppointmentService,
    private readonly projectContext: ProjectPromptContextLoader,
    private readonly tools: BotToolsFactory,
    private readonly models: ModelProvider,
    private readonly escalator: Escalator,
    private readonly cancellation: TurnRegistry,
    private readonly messages: MessagesService,
    private readonly bus: EventBus,
  ) {
    super();
  }

  /** Staff handed a conversation back and asked for the bot's turn now: it runs in the background, as the resume request does not wait for it. */
  onModuleInit(): void {
    this.bus.on(
      'bot.turn-requested',
      ({ conversationId, customerId, force }) => {
        void this.runLocked(conversationId, customerId, { force }).catch(
          (error) => this.logger.error('bot turn on resume failed', error),
        );
      },
    );
  }

  abort(conversationId: string): void {
    this.cancellation.abort(conversationId);
  }

  /** Locks per conversation, so a manual run never overlaps a queued one. */
  runLocked(
    conversationId: string,
    customerId: string,
    options?: { force?: boolean },
  ) {
    return conversationLock.runExclusive(conversationId, () =>
      this.run(conversationId, customerId, options),
    );
  }

  async run(
    conversationId: string,
    customerId: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    // A fresh controller lets a new inbound message cancel this turn mid-flight.
    const controller = this.cancellation.register(conversationId);
    const t0 = Date.now();
    try {
      const [
        settings,
        conversation,
        customer,
        messageRows,
        activeAppointments,
        pastInfo,
      ] = await Promise.all([
        this.studioConfig.get(),
        this.prisma.conversation.findUniqueOrThrow({
          where: { id: conversationId },
        }),
        this.prisma.customer.findUniqueOrThrow({ where: { id: customerId } }),
        // Newest window only: loading the whole conversation to drop all but the last rows was a perf bug (PERF-5).
        this.prisma.message
          .findMany({
            where: { conversationId },
            orderBy: { timestamp: 'desc' },
            take: HISTORY_MESSAGE_LIMIT,
          })
          .then((rows) => rows.reverse()),
        this.active.activeAppointments(customerId),
        this.active.pastCustomerInfo(customerId),
      ]);
      const tLoaded = Date.now();

      if (!settings.aiEngine.enabled) return;
      if (!BOT_TURN_STATUSES.has(conversation.status)) return;

      // Context hygiene: with a booking session start, isolate the history to this session.
      let effective = messageRows;
      if (conversation.bookingSessionStartedAt) {
        const startMs = conversation.bookingSessionStartedAt.getTime();
        const current = messageRows.filter(
          (m) => m.timestamp.getTime() >= startMs,
        );
        if (current.length > 0) effective = current;
      }

      // Dedup guard against double-processing on rapid consecutive webhook hits (FLOW-9).
      const inbound = effective.filter((m) => m.direction === 'inbound');
      const latestInboundId = inbound[inbound.length - 1]?.id;
      if (
        !options.force &&
        latestInboundId &&
        conversation.lastProcessedMessageId === latestInboundId
      ) {
        this.logger.log(
          `inbound message ${latestInboundId} already processed; skipping redundant turn`,
        );
        return;
      }

      const staffCallReason = conversation.staffCallReason || null;
      const state = toConversationState(conversation.state);
      const waClient = this.gateway.isConfigured()
        ? this.gateway.client()
        : undefined;

      const mappedActive = activeAppointments.map((a) => ({
        id: a.id,
        date: toYmd(a.startTime),
        timeSlot: minutesToTime(
          a.startTime.getHours() * 60 + a.startTime.getMinutes(),
        ),
        artistName: a.staff?.name,
        kind: a.kind,
        tattooDescription: a.tattooDescription || undefined,
        status: a.status || undefined,
      }));

      const staticPrompt = buildStaticSystemPrompt({
        state,
        isEscalated: false,
        staffCallReason,
        customInstructions: settings.ironRules.customInstructions ?? undefined,
        healthDeclarationFormUrl: settings.healthDeclaration.formUrl,
        studioPoliciesBlock: formatStudioPoliciesForPrompt(settings),
      });

      const isHealthValid =
        customer.healthDeclarationSigned &&
        isHealthDeclarationValid(
          customer.healthDeclarationDate?.toISOString() ?? null,
          settings.healthDeclaration.validityMonths,
        );

      const historyRecords = effective.map(toHistoryRecord);
      const latestStaffInstruction = [...historyRecords]
        .reverse()
        .find((m) => isVerifiedStaffInstruction(m));
      const activeStaffInstruction = latestStaffInstruction?.body
        ? extractCleanStaffInstruction(latestStaffInstruction.body)
        : null;

      const now = new Date();
      const projectContext = await this.projectContext.load(
        conversation.activeProjectId,
        now,
      );

      const dynamicPrompt = buildDynamicSystemPrompt({
        bookingDate: mappedActive[0]?.date ?? null,
        bookingTime: mappedActive[0]?.timeSlot ?? null,
        activeAppointments: mappedActive,
        tattooInfo: conversation.tattooInfo as Record<string, unknown> | null,
        customerName: customer.name || null,
        returningCustomerInfo: pastInfo.isReturning
          ? {
              pastAppointmentsCount: pastInfo.totalPastAppointments,
              lastArtistName: pastInfo.lastStaffName,
              lastTattooDescription: pastInfo.lastTattooDescription,
            }
          : null,
        healthDeclarationSigned: isHealthValid,
        healthDeclarationDate:
          customer.healthDeclarationDate?.toISOString() ?? null,
        healthDeclarationValidityMonths:
          settings.healthDeclaration.validityMonths,
        healthDeclarationFormUrl: settings.healthDeclaration.formUrl,
        activeStaffInstruction,
        projectContext,
        now,
      });

      const history = buildHistory(
        historyRecords,
        conversation.lastProcessedMessageId,
      );
      ensureTrailingUserMessage(history, activeStaffInstruction);
      applyAnthropicCaching(history);

      const toolsCtx: BotToolsContext = {
        conversationId,
        customerId,
        runtimeConfig: settings,
        conversationState: state,
        conversationStatus: conversation.status,
        staffCallReason,
        waClient,
        customerPhone: customer.phone || undefined,
      };
      const allTools = this.tools.build(toolsCtx);
      const facts = toConversationFacts(activeAppointments);

      const result = await generateText({
        model: this.models.instance(SYSTEM_AI_MODEL),
        // Two system messages, deliberately split (PERF-1 + PERF-2): the static prompt (rules, state,
        // persona; identical across turns of the same state) carries the cache breakpoint, and the dynamic
        // block (temporal context, booking snapshot, tattoo info) sits after it, so its churn never
        // invalidates the cached prefix.
        system: [
          {
            role: 'system' as const,
            content: staticPrompt,
            providerOptions: {
              anthropic: { cacheControl: { type: 'ephemeral' as const } },
            },
          },
          { role: 'system' as const, content: dynamicPrompt },
        ],
        messages: history,
        tools: allTools,
        stopWhen: ({ steps }) =>
          stepCountIs(MAX_TOOL_STEPS)({ steps }) ||
          Boolean(toolsCtx.didSendMessage),
        prepareStep: () => {
          const allowedNow = getAllowedToolNames(
            toolsCtx.conversationState,
            toolsCtx.conversationStatus === 'escalated',
            toolsCtx.staffCallReason ?? staffCallReason,
            Boolean(activeStaffInstruction),
          );
          return {
            activeTools: applyFactGuards(allowedNow, facts).filter(
              (n) => n in allTools,
            ) as Array<keyof typeof allTools>,
          };
        },
        abortSignal: controller.signal,
        ...buildGenerationParams(SYSTEM_AI_MODEL, {
          temperature: 0,
          maxTokens: SYSTEM_AI_MAX_TOKENS,
        }),
      });

      // Turn telemetry (PERF-8): the one log line that says where the time and tokens went.
      const tGenerated = Date.now();
      this.logger.log(
        `agent-timing conv=${conversationId} state=${state} model=${SYSTEM_AI_MODEL} load=${tLoaded - t0}ms generate=${tGenerated - tLoaded}ms steps=${result.steps.length} in=${result.usage.inputTokens ?? '?'} out=${result.usage.outputTokens ?? '?'}`,
      );

      // Punctuation and dash cleanup (LANG-7).
      let replyText = cleanBotPunctuation(result.text);

      // Absolute rule (LANG-8): once send_message fired, the customer already got content.
      if (toolsCtx.didSendMessage) {
        replyText = '';
        if (latestInboundId) {
          await this.prisma.conversation
            .update({
              where: { id: conversationId },
              data: { lastProcessedMessageId: latestInboundId },
            })
            .catch(() => null);
        }
      }
      if (!replyText) return; // a turn that only called a tool (call_staff, send_message) may have no reply

      if (controller.signal.aborted) {
        this.logger.log(`conv=${conversationId} turn aborted before sendText`);
        return;
      }

      // The conversation may have changed during generation (staff took over, triggered an action).
      const fresh = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
      });
      const isBotEscalated =
        toolsCtx.conversationStatus === 'escalated' &&
        Boolean(toolsCtx.staffCallReason);
      const validStatus =
        fresh &&
        (BOT_TURN_STATUSES.has(fresh.status) ||
          (isBotEscalated && fresh.status === 'escalated'));
      const externalStaffIntervention =
        Boolean(fresh?.isStaffCalled) && !isBotEscalated;
      if (
        !fresh ||
        !validStatus ||
        toConversationState(fresh.state) !== toolsCtx.conversationState ||
        externalStaffIntervention
      ) {
        this.logger.log(
          `conv=${conversationId} aborted before sendText: conversation status/state changed (${fresh?.status}/${fresh?.state})`,
        );
        return;
      }

      if (!waClient) throw new Error('WhatsApp credentials not configured');
      const { wamid } = await waClient.sendText({
        to: customer.phone,
        body: replyText,
      });
      await this.messages.record({
        conversationId,
        whatsappMessageId: wamid,
        direction: 'outbound',
        senderType: 'ai_bot',
        type: 'text',
        body: replyText,
        status: 'sent',
        seen: true,
        timestamp: new Date(),
      });
      if (latestInboundId) {
        await this.prisma.conversation.update({
          where: { id: conversationId },
          data: { lastProcessedMessageId: latestInboundId },
        });
      }
      this.logger.log(
        `agent-timing conv=${conversationId} deliver=${Date.now() - tGenerated}ms total=${Date.now() - t0}ms`,
      );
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
      this.cancellation.release(conversationId, controller);
    }
  }
}
