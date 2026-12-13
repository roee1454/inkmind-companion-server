import type { ModelMessage } from 'ai';
import type {
  Conversation,
  Customer,
  Message,
} from '../../../generated/prisma/client.js';
import type {
  AppointmentKind,
  ConversationState,
} from '../../../generated/prisma/enums.js';
import {
  minutesToTime,
  toYmd,
} from '../../../platform/common/time/date-utils.js';
import { toConversationState } from '../../../domain/conversations/state/state.rules.js';
import {
  extractCleanStaffInstruction,
  isVerifiedStaffInstruction,
} from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { isHealthDeclarationValid } from '../../../domain/customers/health/health-declaration.rules.js';
import {
  applyAnthropicCaching,
  buildHistory,
  ensureTrailingUserMessage,
} from './history.rules.js';
import {
  formatStudioPoliciesForPrompt,
  type StudioAgentRuntimeConfig,
} from '../config/config.rules.js';
import { toHistoryRecord } from './turn.rules.js';
import {
  buildDynamicSystemPrompt,
  buildStaticSystemPrompt,
} from '../prompts/prompts.rules.js';
import type { ProjectPromptContext } from '../prompts/project-context.rules.js';

/** The fields of an active appointment the prompt reads. */
export interface PromptAppointment {
  id: string;
  startTime: Date;
  kind: AppointmentKind;
  tattooDescription: string | null;
  status: string | null;
  staff?: { name: string } | null;
}

export interface PromptPastInfo {
  isReturning: boolean;
  totalPastAppointments: number;
  lastStaffName: string | null;
  lastTattooDescription: string | null;
}

export interface TurnPromptInput {
  settings: StudioAgentRuntimeConfig;
  conversation: Conversation;
  customer: Customer;
  /** The messages the model reads, oldest first, already limited to the booking session. */
  messages: Message[];
  activeAppointments: PromptAppointment[];
  pastInfo: PromptPastInfo;
  projectContext: ProjectPromptContext | null;
  artists: Array<{ id: string; name: string }>;
  now: Date;
}

export interface TurnPrompt {
  state: ConversationState;
  /** Rules, state and persona: identical across turns of the same state, so it carries the cache breakpoint. */
  staticPrompt: string;
  /** Temporal context, booking snapshot and tattoo info: changes every turn, so it sits after the cached prefix. */
  dynamicPrompt: string;
  history: ModelMessage[];
  /** The latest instruction staff wrote for the bot, when there is one. */
  activeStaffInstruction: string | null;
}

/** Everything the model is told for one turn, from what the loader read. */
export function buildTurnPrompt(input: TurnPromptInput): TurnPrompt {
  const { settings, conversation, customer, activeAppointments, pastInfo } =
    input;
  const state = toConversationState(conversation.state);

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
    staffCallReason: conversation.staffCallReason || null,
    customInstructions: settings.ironRules.customInstructions ?? undefined,
    healthDeclarationFormUrl: settings.healthDeclaration.formUrl,
    studioPoliciesBlock: formatStudioPoliciesForPrompt(settings),
  });

  const historyRecords = input.messages.map(toHistoryRecord);
  const latestStaffInstruction = [...historyRecords]
    .reverse()
    .find((m) => isVerifiedStaffInstruction(m));
  const activeStaffInstruction = latestStaffInstruction?.body
    ? extractCleanStaffInstruction(latestStaffInstruction.body)
    : null;

  const healthDeclarationDate =
    customer.healthDeclarationDate?.toISOString() ?? null;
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
    healthDeclarationSigned:
      customer.healthDeclarationSigned &&
      isHealthDeclarationValid(
        healthDeclarationDate,
        settings.healthDeclaration.validityMonths,
      ),
    healthDeclarationDate,
    healthDeclarationValidityMonths: settings.healthDeclaration.validityMonths,
    healthDeclarationFormUrl: settings.healthDeclaration.formUrl,
    activeStaffInstruction,
    projectContext: input.projectContext,
    artists: input.artists
      .map(({ id, name }) => ({ id, name: name.trim() }))
      .filter((a) => a.name),
    now: input.now,
  });

  const history = buildHistory(
    historyRecords,
    conversation.lastProcessedMessageId,
  );
  ensureTrailingUserMessage(history, activeStaffInstruction);
  applyAnthropicCaching(history);

  return {
    state,
    staticPrompt,
    dynamicPrompt,
    history,
    activeStaffInstruction,
  };
}
