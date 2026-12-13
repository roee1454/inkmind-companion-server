import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { AnthropicModule } from '../../integrations/anthropic/anthropic.module.js';
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { AgentStatusController } from './status/status.controller.js';
import { AgentStatusService } from './status/status.service.js';
import { StudioAgentConfigService } from './config/config.service.js';
import { BotConversationReads } from './reads/conversation-reads.service.js';
import { BotGeneration } from './generation/generation.service.js';
import { BotStudioReads } from './reads/studio-reads.service.js';
import { BotToolsService } from './generation/tools.service.js';
import { BotTranscription } from './queue/transcription.service.js';
import { BotTurnDelivery } from './delivery/turn-delivery.service.js';
import { BotTurnTrigger } from './queue/turn-trigger.service.js';
import { ConversationTurnQueue } from './queue/turn.queue.js';
import { BotTurnLoader } from './turn/turn.loader.js';
import { BotTurnService } from './turn/turn.service.js';
import { BotTurnWorker } from './queue/turn.worker.js';
import { BotRouter } from './routing/router.service.js';
import { Escalator } from './delivery/escalator.service.js';
import { ProjectPromptContextLoader } from './turn/project-prompt-context.loader.js';

/**
 * The customer-facing WhatsApp bot: it listens for inbound messages, debounces and queues a turn,
 * lets the model answer with its tools, and hands the conversation to staff when it cannot.
 */
@Module({
  imports: [
    AnthropicModule,
    AppointmentsModule,
    ClosuresModule,
    ConversationsModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    WaitlistModule,
    WhatsAppModule,
  ],
  controllers: [AgentStatusController],
  providers: [
    SpeechToText,
    AgentStatusService,
    StudioAgentConfigService,
    BotConversationReads,
    BotStudioReads,
    ProjectPromptContextLoader,
    BotToolsService,
    Escalator,
    BotTurnLoader,
    BotGeneration,
    BotRouter,
    BotTurnDelivery,
    BotTurnService,
    BotTranscription,
    ConversationTurnQueue,
    BotTurnWorker,
    BotTurnTrigger,
  ],
})
export class BotModule {}
