import { Injectable } from '@nestjs/common';
import type {
  Conversation,
  Customer,
  Message,
} from '../../../generated/prisma/client.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { BotStudioReads } from '../reads/studio-reads.service.js';
import { BotConversationReads } from '../reads/conversation-reads.service.js';
import { StudioAgentConfigService } from '../config/config.service.js';
import { FAQ_BLOCK_MAX_ITEMS } from '../faq/faq-block.rules.js';
import { BOT_HISTORY_LIMIT } from './turn.rules.js';
import type { StudioAgentRuntimeConfig } from '../config/config.rules.js';

export interface BotTurnData {
  settings: StudioAgentRuntimeConfig;
  conversation: Conversation;
  customer: Customer;
  /** The newest window of the conversation, oldest first. */
  messages: Message[];
  activeAppointments: Awaited<
    ReturnType<ActiveAppointmentService['activeAppointments']>
  >;
  pastInfo: Awaited<ReturnType<ActiveAppointmentService['pastCustomerInfo']>>;
  /** The active artists: their ids reach the model every turn (prompts/artist-roster.rules.ts). */
  artists: Array<{ id: string; name: string }>;
  faqs: Array<{ question: string; answer: string }>;
}

/** Reads what one bot turn needs to know, all at once. */
@Injectable()
export class BotTurnLoader {
  constructor(
    private readonly config: StudioAgentConfigService,
    private readonly reads: BotConversationReads,
    private readonly studio: BotStudioReads,
    private readonly active: ActiveAppointmentService,
  ) {}

  async load(conversationId: string, customerId: string): Promise<BotTurnData> {
    const [
      settings,
      conversation,
      customer,
      messages,
      activeAppointments,
      pastInfo,
      artists,
      faqs,
    ] = await Promise.all([
      this.config.get(),
      this.reads.conversation(conversationId),
      this.reads.customer(customerId),
      this.reads.recentMessages(conversationId, BOT_HISTORY_LIMIT),
      this.active.activeAppointments(customerId),
      this.active.pastCustomerInfo(customerId),
      this.studio.activeArtists(),
      this.studio.allFaqs(FAQ_BLOCK_MAX_ITEMS),
    ]);
    return {
      settings,
      conversation,
      customer,
      messages,
      activeAppointments,
      pastInfo,
      artists: artists.map(({ id, name }) => ({ id, name })),
      faqs: faqs.map(({ question, answer }) => ({ question, answer })),
    };
  }
}
