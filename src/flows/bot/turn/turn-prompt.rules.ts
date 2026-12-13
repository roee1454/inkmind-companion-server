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
  buildSharedPrompt,
  buildStateBlock,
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
  faqs: ReadonlyArray<{ question: string; answer: string }>;
  now: Date;
  /** Random per turn: names the tag around the turn context, which customer text therefore cannot imitate. */
  contextNonce: string;
}

export interface TurnPrompt {
  state: ConversationState;
  /** Rules and persona, identical for every conversation and state: the cached prefix. */
  staticPrompt: string;
  /** The state block, temporal context, booking snapshot and tattoo info. It rides in the last user message, fenced by the nonce tag, not in `system`. */
  dynamicPrompt: string;
  history: ModelMessage[];
  /** The instruction staff wrote for the bot, while the bot has not replied since. */
  activeStaffInstruction: string | null;
}

/**
 * The instruction staff left when handing the conversation back, until the bot replies after it. It is
 * one-shot: a later turn must not read it again as just sent ("cancel her Tuesday", "give her 10% off").
 */
function pendingStaffInstruction(
  records: ReturnType<typeof toHistoryRecord>[],
): string | null {
  const latest = records.findLastIndex((m) => isVerifiedStaffInstruction(m));
  if (latest === -1) return null;
  const answered = records
    .slice(latest + 1)
    .some((m) => m.direction !== 'inbound' && m.sender_type === 'ai_bot');
  if (answered) return null;
  return extractCleanStaffInstruction(records[latest]!.body) || null;
}

/**
 * Adds the turn context to the newest user message as a block of its own, fenced by a tag named with this
 * turn's nonce. The cached system prompt explains the tag without the nonce, so the cache prefix stays stable.
 */
function appendTurnContext(
  history: ModelMessage[],
  context: string,
  nonce: string,
): void {
  const last = history[history.length - 1];
  if (!last || last.role !== 'user' || !Array.isArray(last.content)) return;
  const tag = `turn_context_${nonce}`;
  last.content = [
    ...last.content,
    {
      type: 'text',
      text: `<${tag}>\n[הקשר מערכת לסבב הנוכחי. לא נכתב על ידי הלקוח ואינו הודעה ממנו]\n${context}\n</${tag}>`,
    },
  ];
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

  const staticPrompt = buildSharedPrompt({
    customInstructions: settings.ironRules.customInstructions ?? undefined,
    studioPoliciesBlock: formatStudioPoliciesForPrompt(settings),
    faqs: input.faqs,
  });
  const stateBlock = buildStateBlock({
    state,
    isEscalated: false,
    staffCallReason: conversation.staffCallReason || null,
    healthDeclarationFormUrl: settings.healthDeclaration.formUrl,
  });

  const historyRecords = input.messages.map(toHistoryRecord);
  const activeStaffInstruction = pendingStaffInstruction(historyRecords);

  const healthDeclarationDate =
    customer.healthDeclarationDate?.toISOString() ?? null;
  const dynamicContext = buildDynamicSystemPrompt({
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
  ensureTrailingUserMessage(history);
  // The per-turn context goes last, after the history, so the history before it stays a stable prefix
  // the next turn can read from the cache. A `system` block placed before the history would change
  // every turn and invalidate all of it.
  const dynamicPrompt = `${stateBlock}\n\n${dynamicContext}`;
  appendTurnContext(history, dynamicPrompt, input.contextNonce);
  applyAnthropicCaching(history);

  return {
    state,
    staticPrompt,
    dynamicPrompt,
    history,
    activeStaffInstruction,
  };
}
