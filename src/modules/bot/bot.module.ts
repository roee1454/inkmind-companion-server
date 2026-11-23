import { Global, Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ClosuresModule } from '../closures/closures.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { BotTurnRunner } from './turns/bot-turn-runner.js';
import { BotTurnScheduler } from './turns/bot-turn.scheduler.js';
import { ConversationTurnQueue } from './turns/conversation-turn.queue.js';
import { ConversationTurnWorker } from './turns/conversation-turn.worker.js';
import { BotTurnInboundService } from './turns/bot-turn-inbound.service.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { INBOUND_MESSAGE_HANDLER } from '../whatsapp/webhook/inbound-message-handler.js';
import { AgentStatusController } from './agent-status.controller.js';
import { AgentStatusService } from './agent-status.service.js';
import { BotAppointmentsService } from './bot-appointments.service.js';
import { BotTurnService } from './bot-turn.service.js';
import { Escalator } from './escalator.service.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { InquiryProjectService } from './inquiry-project.service.js';
import { ModelProvider } from './model-provider.service.js';
import { ProjectPromptContextLoader } from './project-prompt-context.service.js';
import { StudioAgentConfigService } from './studio-agent-config.service.js';
import { BotToolsFactory } from './tools/bot-tools.factory.js';
import { TurnCancellation } from './turn-cancellation.js';

/**
 * The customer-facing WhatsApp bot: AI turn, prompts, tools, and the turn queue/scheduler/worker.
 */
@Global()
@Module({
  imports: [
    AppointmentsModule,
    GoogleCalendarModule,
    ClosuresModule,
    ConversationStateModule,
    ConversationsModule,
    PaymentsModule,
    SettingsModule,
    WhatsAppCoreModule,
  ],
  controllers: [AgentStatusController],
  providers: [
    AgentStatusService,
    TurnCancellation,
    ModelProvider,
    StudioAgentConfigService,
    ProjectPromptContextLoader,
    InquiryProjectService,
    BotAppointmentsService,
    BotToolsFactory,
    Escalator,
    BotTurnService,
    { provide: BotTurnRunner, useExisting: BotTurnService },
    SpeechToText,
    BotTurnScheduler,
    ConversationTurnQueue,
    ConversationTurnWorker,
    BotTurnInboundService,
    { provide: INBOUND_MESSAGE_HANDLER, useExisting: BotTurnInboundService },
  ],
  exports: [
    BotTurnRunner,
    BotTurnService,
    BotTurnScheduler,
    ConversationTurnQueue,
    BotAppointmentsService,
    TurnCancellation,
    ModelProvider,
    BotTurnInboundService,
    INBOUND_MESSAGE_HANDLER,
  ],
})
export class BotModule {}
