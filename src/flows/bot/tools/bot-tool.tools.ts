import type { Tool } from 'ai';
import type { CustomerLanguage } from '../../../domain/whatsapp/customer-text.rules.js';
import type { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { WhatsAppClient } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { StudioAgentRuntimeConfig } from '../config/config.rules.js';
import type { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import type { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import type { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import type { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import type { ProjectsService } from '../../../domain/projects/projects.service.js';
import type { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import type { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import type { AppointmentAvailabilityService } from '../../../domain/appointments/availability/availability.service.js';
import type { AppointmentHoldsService } from '../../../domain/appointments/availability/holds.service.js';
import type { InquiryProjectService } from '../../../domain/projects/inquiry/inquiry-project.service.js';
import type { PendingAction } from './booking/pending-action.rules.js';
import type { BotConversationReads } from '../reads/conversation-reads.service.js';
import type { BotStudioReads } from '../reads/studio-reads.service.js';
import type { GuardedSend } from '../delivery/turn-delivery.service.js';

/** The Nest services a bot tool may use. Injected once; every turn builds its tools over them. */
export interface BotToolServices {
  conversations: BotConversationReads;
  studio: BotStudioReads;
  availability: AppointmentAvailabilityService;
  holds: AppointmentHoldsService;
  active: ActiveAppointmentService;
  inquiry: InquiryProjectService;
  projectPolicy: ProjectPolicyService;
  notifications: NotificationsService;
  messages: MessagesService;
  writer: AppointmentWriter;
  waitlist: WaitlistService;
  projects: ProjectsService;
}

/** Conversation columns a transition may write with the state. `state` is deliberately absent: only `transitionState` moves it. */
export type ConversationFields = Omit<
  Prisma.ConversationUncheckedUpdateInput,
  'state'
>;

export interface ToolFactoryContext {
  services: BotToolServices;
  conversationId: string;
  /** Language of the customer's latest messages; deterministic texts are sent in it. */
  customerLanguage: CustomerLanguage;
  customerId: string;
  runtimeConfig?: StudioAgentRuntimeConfig;
  /**
   * Live conversation state, updated mid-turn by `transitionState`, so `prepareStep` re-gates the tool set
   * after a state-changing tool. Factories that destructure this capture the turn-START value.
   */
  conversationState: ConversationState;
  /** Live status ('bot_active' | 'escalated' | ...), synced by `escalate` for the same re-gating. */
  conversationStatus?: string;
  staffCallReason?: string | null;
  waClient?: WhatsAppClient;
  customerPhone?: string;
  didSendMessage?: boolean;

  /**
   * Hands the conversation to staff and re-gates the tool set for the rest of the turn. `appointmentId`
   * names the appointment the call is about, so the staff action answering it acts on that one.
   */
  escalate: (
    reason: string,
    activeProjectId?: string,
    details?: string,
    appointmentId?: string,
  ) => Promise<void>;
  /** Remembers a step the customer was asked to confirm; null forgets it. */
  setPendingAction: (action: PendingAction | null) => Promise<void>;
  /** Runs `fn` in one database transaction, for a move that must land together with a transition. */
  inTransaction: <T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ) => Promise<T>;
  /** The only sanctioned way for a tool to change conversation `state`: validates, then syncs the live fields above. */
  transitionState: (
    to: ConversationState,
    opts: { reason: string; extra?: ConversationFields },
    tx?: Prisma.TransactionClient,
  ) => Promise<{ from: ConversationState }>;
  notifyStaff: (
    title: string,
    message: string,
    type?: 'info' | 'warning' | 'error',
    link?: string,
  ) => Promise<void>;
  /** Sends one part of the reply now, through the same guards as the final reply. */
  sendPart: (text: string) => Promise<GuardedSend>;
  /** `Tool` with default generics: `ReturnType<typeof tool>` collapses the generic to `Tool<never, never>`. */
  botTool: <T extends z.ZodTypeAny>(
    description: string,
    inputSchema: T,
    execute: (input: z.infer<T>) => Promise<unknown>,
  ) => Tool;
}

/**
 * Sends a deterministic template message straight to WhatsApp and stores it, marking
 * `ctx.didSendMessage` so the turn completes without redundant model text.
 */
export async function sendDeterministicMessage(
  ctx: ToolFactoryContext,
  text: string,
): Promise<{ sent: boolean; text: string }> {
  const { waClient, customerPhone } = ctx;
  if (!waClient || !customerPhone) return { sent: false, text };
  try {
    const { wamid } = await waClient.sendText({
      to: customerPhone,
      body: text,
    });
    ctx.didSendMessage = true;
    await ctx.services.messages.record({
      conversationId: ctx.conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'ai_bot',
      type: 'text',
      body: text,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
    });
    return { sent: true, text };
  } catch (error) {
    console.error(
      '[sendDeterministicMessage] Failed to send template text:',
      error,
    );
    return { sent: false, text };
  }
}
