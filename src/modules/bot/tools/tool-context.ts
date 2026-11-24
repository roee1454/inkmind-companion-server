import type { Tool } from 'ai';
import type { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { WhatsAppClient } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { StudioAgentRuntimeConfig } from '../../../integrations/ai/studio-agent-config.js';
import type { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import type { MessagesService } from '../../../domain/conversations/messages.service.js';
import type { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import type { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import type { ProjectsService } from '../../../domain/projects/projects.service.js';
import type { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import type { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import type { AppointmentAvailabilityService } from '../../../domain/appointments/appointment-availability.service.js';
import type { AppointmentHoldsService } from '../../../domain/appointments/appointment-holds.service.js';
import type { InquiryProjectService } from '../../../domain/projects/inquiry-project.service.js';

/** The Nest services a bot tool may use. Injected once; every turn builds its tools over them. */
export interface BotToolServices {
  prisma: PrismaService;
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

/** Conversation columns a tool may change. `state` is deliberately absent: only `transitionState` moves it (FLOW-5). */
export type ConversationFields = Omit<
  Prisma.ConversationUncheckedUpdateInput,
  'state'
>;

export interface ToolFactoryContext {
  services: BotToolServices;
  conversationId: string;
  customerId: string;
  runtimeConfig?: StudioAgentRuntimeConfig;
  /**
   * Live conversation state, updated mid-turn by `transitionState`, so `prepareStep` re-gates the tool set
   * after a state-changing tool (FLOW-8). Factories that destructure this capture the turn-START value.
   */
  conversationState: ConversationState;
  /** Live status ('bot_active' | 'escalated' | ...), synced by `updateConversation` for the same re-gating. */
  conversationStatus?: string;
  staffCallReason?: string | null;
  waClient?: WhatsAppClient;
  customerPhone?: string;
  didSendMessage?: boolean;

  updateConversation: (fields: ConversationFields) => Promise<void>;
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
  /** `Tool` with default generics: `ReturnType<typeof tool>` collapses the generic to `Tool<never, never>`. */
  botTool: <T extends z.ZodTypeAny>(
    description: string,
    inputSchema: T,
    execute: (input: z.infer<T>) => Promise<unknown>,
  ) => Tool;
}
