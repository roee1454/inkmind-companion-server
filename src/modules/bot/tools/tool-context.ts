import type { Tool } from 'ai';
import type { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../infra/prisma/tx.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { StudioAgentRuntimeConfig } from '../ai/studio-agent-config.js';
import type { PrismaService } from '../../../infra/prisma/prisma.service.js';
import type { AppointmentWriter } from '../../scheduling/appointment.writer.js';
import type { CustomerMessaging } from '../../customer-messaging/customer-messaging.service.js';
import type { NotificationsService } from '../../notifications/notifications.service.js';
import type { ProjectPolicyService } from '../../settings/project-policy/project-policy.service.js';
import type { ActiveAppointmentService } from '../../appointments/active-appointment.service.js';
import type { AppointmentsService } from '../../appointments/appointments.service.js';
import type { AvailabilityService } from '../../scheduling/availability.service.js';
import type { BotHoldService } from '../bot-hold.service.js';
import type { InquiryProjectService } from '../inquiry-project.service.js';

/** The Nest services a bot tool may use. Injected once; every turn builds its tools over them. */
export interface BotToolServices {
  prisma: PrismaService;
  availability: AvailabilityService;
  holds: BotHoldService;
  appointments: AppointmentsService;
  active: ActiveAppointmentService;
  inquiry: InquiryProjectService;
  projectPolicy: ProjectPolicyService;
  notifications: NotificationsService;
  messaging: CustomerMessaging;
  writer: AppointmentWriter;
}

/** Conversation columns a tool may change. `state` is deliberately absent: only `transitionState` moves it. */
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
   * after a state-changing tool. Always read it as `ctx.conversationState`: a destructured copy is the
   * state at the start of the turn.
   */
  readonly conversationState: ConversationState;
  /** Why the bot called staff during this turn, or null: the tool set narrows to handoff helpers once it did. */
  escalatedReason: string | null;
  didSendMessage?: boolean;

  /** Hands the conversation to staff with a reason (and any other columns that go with it). */
  escalate: (reason: string, extra?: ConversationFields) => Promise<void>;
  /**
   * The only sanctioned way for a tool to change conversation `state`: validates, then syncs the live
   * fields above. `escalateAs` hands the conversation to staff in the same write.
   */
  transitionState: (
    to: ConversationState,
    opts: { reason: string; extra?: ConversationFields; escalateAs?: string },
    tx?: Tx,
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
