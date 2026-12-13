import { Injectable } from '@nestjs/common';
import { tool } from 'ai';
import type { z } from 'zod';

import type { CustomerLanguage } from '../../../domain/whatsapp/customer-text.rules.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { WhatsAppClient } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { StudioAgentRuntimeConfig } from '../config/config.rules.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { AppointmentAvailabilityService } from '../../../domain/appointments/availability/availability.service.js';
import { AppointmentHoldsService } from '../../../domain/appointments/availability/holds.service.js';
import { InquiryProjectService } from '../../../domain/projects/inquiry/inquiry-project.service.js';
import { buildArtistTools } from '../tools/artist.tools.js';
import { buildAvailabilityTools } from '../tools/booking/availability.tools.js';
import { buildBaseTools } from '../tools/base.tools.js';
import { buildCancellationTools } from '../tools/booking/cancellation.tools.js';
import { buildBookingConfirmationTools } from '../tools/booking/confirmation.tools.js';
import { buildBookingCreationTools } from '../tools/booking/creation.tools.js';
import { buildDateTools } from '../tools/booking/date.tools.js';
import { buildHealthDeclarationTools } from '../tools/health-declaration.tools.js';
import { buildSupportTools } from '../tools/support.tools.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { buildWaitlistTools } from '../tools/waitlist.tools.js';
import { BotConversationReads } from '../reads/conversation-reads.service.js';
import { BotStudioReads } from '../reads/studio-reads.service.js';
import { BotTurnDelivery } from '../delivery/turn-delivery.service.js';
import type {
  ConversationFields,
  ToolFactoryContext,
} from '../tools/bot-tool.tools.js';

/** The per-turn state the tools share. Mutable during a turn: see `ToolFactoryContext` for the re-gating contract. */
export interface BotToolsContext {
  conversationId: string;
  customerId: string;
  customerLanguage: CustomerLanguage;
  runtimeConfig?: StudioAgentRuntimeConfig;
  conversationState: ConversationState;
  conversationStatus?: string;
  staffCallReason?: string | null;
  waClient?: WhatsAppClient;
  customerPhone?: string;
  /** A deterministic message said everything this turn needs: the turn ends without model text. */
  didSendMessage?: boolean;
  /** A `send_message` part went out; the final reply may add to it, or be empty. */
  sentPart?: boolean;
  /** A `send_message` part exposed internal text: the turn ends and goes to staff like a leaking reply. */
  heldBack?: string;
  customerSentImage?: boolean;
  signal?: AbortSignal;
}

/** Builds the bot's tool set for one turn over the injected services. */
@Injectable()
export class BotToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly conversationReads: BotConversationReads,
    private readonly studioReads: BotStudioReads,
    private readonly machine: ConversationStateService,
    private readonly availability: AppointmentAvailabilityService,
    private readonly holds: AppointmentHoldsService,
    private readonly active: ActiveAppointmentService,
    private readonly inquiry: InquiryProjectService,
    private readonly projectPolicy: ProjectPolicyService,
    private readonly notifications: NotificationsService,
    private readonly messages: MessagesService,
    private readonly writer: AppointmentWriter,
    private readonly waitlist: WaitlistService,
    private readonly projects: ProjectsService,
    private readonly delivery: BotTurnDelivery,
  ) {}

  build(ctx: BotToolsContext) {
    // Status and escalation changes are mirrored into the shared ctx so `prepareStep` re-gates the tool
    // set mid-turn. Conversation *state* never goes through here: that is `transitionState`'s job.
    const mirror = (fields: ConversationFields) => {
      if (typeof fields.status === 'string')
        ctx.conversationStatus = fields.status;
      if ('staffCallReason' in fields)
        ctx.staffCallReason =
          (fields.staffCallReason as string | null | undefined) || null;
    };
    const escalate: ToolFactoryContext['escalate'] = async (
      reason,
      activeProjectId,
      details,
      appointmentId,
    ) => {
      mirror({ status: 'escalated', staffCallReason: reason });
      await this.conversations.escalate(
        ctx.conversationId,
        reason,
        activeProjectId,
        details,
        appointmentId,
      );
    };
    const transitionState: ToolFactoryContext['transitionState'] = async (
      to,
      opts,
      tx,
    ) => {
      const result = await this.machine.transition(
        ctx.conversationId,
        to,
        { actor: 'bot', reason: opts.reason, extra: opts.extra },
        tx,
      );
      ctx.conversationState = to;
      if (opts.extra) mirror(opts.extra);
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
    const sendPart: ToolFactoryContext['sendPart'] = async (text) => {
      const outcome = await this.delivery.sendGuarded({
        turn: ctx,
        to: ctx.customerPhone ?? '',
        text,
      });
      if (outcome.status === 'leak')
        ctx.heldBack = `${outcome.reason}: ${outcome.excerpt}`;
      if (outcome.status === 'sent') {
        // The staff handoff about the deposit went out: nothing the model adds may follow it.
        if (outcome.depositHeld) ctx.didSendMessage = true;
        else ctx.sentPart = true;
      }
      return outcome;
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
        conversations: this.conversationReads,
        studio: this.studioReads,
        availability: this.availability,
        holds: this.holds,
        active: this.active,
        inquiry: this.inquiry,
        projectPolicy: this.projectPolicy,
        notifications: this.notifications,
        messages: this.messages,
        writer: this.writer,
        waitlist: this.waitlist,
        projects: this.projects,
      },
      conversationId: ctx.conversationId,
      customerId: ctx.customerId,
      customerLanguage: ctx.customerLanguage,
      runtimeConfig: ctx.runtimeConfig,
      conversationState: ctx.conversationState,
      waClient: ctx.waClient,
      customerPhone: ctx.customerPhone,
      escalate,
      setPendingAction: (action) =>
        this.conversations.setPendingAction(ctx.conversationId, action),
      inTransaction: (fn) => this.prisma.$transaction(fn),
      transitionState,
      notifyStaff,
      sendPart,
      botTool,
      get didSendMessage() {
        return ctx.didSendMessage;
      },
      set didSendMessage(v) {
        ctx.didSendMessage = v;
      },
      get conversationStatus() {
        return ctx.conversationStatus;
      },
      get staffCallReason() {
        return ctx.staffCallReason;
      },
    };

    return {
      ...buildBaseTools(factoryCtx),
      ...buildArtistTools(factoryCtx),
      ...buildAvailabilityTools(factoryCtx),
      ...buildBookingCreationTools(factoryCtx),
      ...buildBookingConfirmationTools(factoryCtx),
      ...buildCancellationTools(factoryCtx),
      ...buildWaitlistTools(factoryCtx),
      ...buildSupportTools(factoryCtx),
      ...buildDateTools(factoryCtx),
      ...buildHealthDeclarationTools(factoryCtx),
    };
  }
}
