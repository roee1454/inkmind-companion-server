import { Injectable } from '@nestjs/common';
import { tool, type Tool, type ToolExecutionOptions } from 'ai';
import type { z } from 'zod';

import { allowedTools, toConversationFacts } from '../ai/allowed-tools.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { StudioAgentRuntimeConfig } from '../ai/studio-agent-config.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { escalate as escalation } from '../../conversation-state/conversation-handoff.js';
import { AppointmentWriter } from '../../scheduling/appointment.writer.js';
import { ConversationStateService } from '../../conversation-state/conversation-state.service.js';
import { CustomerMessaging } from '../../customer-messaging/customer-messaging.service.js';
import { conversationLink } from '../../notifications/notifications.rules.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { ProjectPolicyService } from '../../settings/project-policy/project-policy.service.js';
import { ActiveAppointmentService } from '../../appointments/active-appointment.service.js';
import { AppointmentsService } from '../../appointments/appointments.service.js';
import { AvailabilityService } from '../../scheduling/availability.service.js';
import { BotHoldService } from '../bot-hold.service.js';
import { InquiryProjectService } from '../inquiry-project.service.js';
import { buildArtistTools } from './artist.tools.js';
import { buildAvailabilityTools } from './availability.tools.js';
import { buildBaseTools } from './base.tools.js';
import { buildCancellationTools } from './cancellation.tools.js';
import { buildBookingCreationTools } from './creation.tools.js';
import { buildDateTools } from './date.tools.js';
import { buildHealthDeclarationTools } from './health-declaration.tools.js';
import { buildSupportTools } from './support.tools.js';
import { buildWaitlistTools } from './waitlist.tools.js';
import type { ToolFactoryContext } from './tool-context.js';

/** The per-turn state the tools share. Mutable during a turn: see `ToolFactoryContext` for the re-gating contract. */
export interface BotToolsContext {
  conversationId: string;
  customerId: string;
  runtimeConfig?: StudioAgentRuntimeConfig;
  conversationState: ConversationState;
  escalatedReason?: string | null;
  didSendMessage?: boolean;
}

/** Builds the bot's tool set for one turn over the injected services. */
@Injectable()
export class BotToolsFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
    private readonly availability: AvailabilityService,
    private readonly holds: BotHoldService,
    private readonly appointments: AppointmentsService,
    private readonly active: ActiveAppointmentService,
    private readonly inquiry: InquiryProjectService,
    private readonly projectPolicy: ProjectPolicyService,
    private readonly notifications: NotificationsService,
    private readonly messaging: CustomerMessaging,
    private readonly writer: AppointmentWriter,
  ) {}

  build(ctx: BotToolsContext) {
    // An escalation is mirrored into the shared ctx so `prepareStep` narrows the tool set mid-turn.
    const escalate: ToolFactoryContext['escalate'] = async (reason, extra) => {
      await this.prisma.conversation.update({
        where: { id: ctx.conversationId },
        data: { ...extra, ...escalation(reason) },
      });
      ctx.escalatedReason = reason;
    };
    const transitionState: ToolFactoryContext['transitionState'] = async (
      to,
      opts,
      tx,
    ) => {
      const result = await this.machine.transition(
        ctx.conversationId,
        to,
        {
          actor: 'bot',
          reason: opts.reason,
          extra: {
            ...opts.extra,
            ...(opts.escalateAs ? escalation(opts.escalateAs) : {}),
          },
        },
        tx,
      );
      ctx.conversationState = to;
      if (opts.escalateAs) ctx.escalatedReason = opts.escalateAs;
      return result;
    };
    const notifyStaff: ToolFactoryContext['notifyStaff'] = async (
      title,
      message,
      type = 'warning',
      link,
    ) => {
      await this.notifications
        .create({
          title,
          message,
          type,
          link: link || conversationLink(ctx.conversationId),
        })
        .catch(() => null);
    };
    // Wraps the AI SDK's tool() so an exception becomes a message the model can act on.
    const botTool = <T extends z.ZodTypeAny>(
      description: string,
      inputSchema: T,
      execute: (input: z.infer<T>) => Promise<unknown>,
    ) =>
      tool({
        description,
        inputSchema,
        execute: async (input) => {
          try {
            return await execute(input as z.infer<T>);
          } catch (error) {
            console.error('[AI Tool Error]', error);
            return {
              status: 'error',
              message:
                'התרחשה תקלה טכנית בגישה לבסיס הנתונים. אנא קרא ל-call_staff עם הסיבה unhandled_query.',
            };
          }
        },
      });

    // Getters and setters keep the live fields shared between the turn and every tool.
    const factoryCtx: ToolFactoryContext = {
      services: {
        prisma: this.prisma,
        availability: this.availability,
        holds: this.holds,
        appointments: this.appointments,
        active: this.active,
        inquiry: this.inquiry,
        projectPolicy: this.projectPolicy,
        notifications: this.notifications,
        messaging: this.messaging,
        writer: this.writer,
      },
      conversationId: ctx.conversationId,
      customerId: ctx.customerId,
      runtimeConfig: ctx.runtimeConfig,
      escalate,
      transitionState,
      notifyStaff,
      botTool,
      get conversationState() {
        return ctx.conversationState;
      },
      get didSendMessage() {
        return ctx.didSendMessage;
      },
      set didSendMessage(v) {
        ctx.didSendMessage = v;
      },
      get escalatedReason() {
        return ctx.escalatedReason ?? null;
      },
    };

    const tools = {
      ...buildBaseTools(factoryCtx),
      ...buildArtistTools(factoryCtx),
      ...buildAvailabilityTools(factoryCtx),
      ...buildBookingCreationTools(factoryCtx),
      ...buildCancellationTools(factoryCtx),
      ...buildWaitlistTools(factoryCtx),
      ...buildSupportTools(factoryCtx),
      ...buildDateTools(factoryCtx),
      ...buildHealthDeclarationTools(factoryCtx),
    };
    return this.onlyWhenAllowed(tools, ctx);
  }

  /**
   * The model is only offered the tools `allowedTools` lets through, but it can still name another one, and
   * the state or the facts may have changed since it was offered. Each tool is checked again, against the
   * live state and the appointments as they are now, right before it runs.
   */
  private onlyWhenAllowed<T extends Record<string, Tool>>(
    tools: T,
    ctx: BotToolsContext,
  ): T {
    const guarded = Object.entries(tools).map(([name, definition]) => {
      const execute = definition.execute;
      if (!execute) return [name, definition] as const;
      return [
        name,
        {
          ...definition,
          execute: async (
            input: unknown,
            options: ToolExecutionOptions<never>,
          ) => {
            const facts = toConversationFacts(
              await this.active.allForBot(ctx.customerId),
            );
            const allowed = allowedTools({
              state: ctx.conversationState,
              facts,
              escalated: Boolean(ctx.escalatedReason),
            });
            if (!allowed.includes(name))
              return {
                status: 'error',
                message:
                  'הכלי הזה אינו זמין כרגע: מצב השיחה או פרטי התורים של הלקוח לא מאפשרים אותו. אל תנסה שוב; המשך בשיחה או קרא ל-call_staff אם צריך.',
              };
            return execute(input, options);
          },
        },
      ] as const;
    });
    return Object.fromEntries(guarded) as T;
  }
}
