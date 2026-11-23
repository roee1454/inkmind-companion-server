import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { CustomerMessagingModule } from '../customer-messaging/customer-messaging.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AgentStatusController } from './agent-status.controller.js';
import { AgentStatusService } from './agent-status.service.js';
import { BotHoldService } from './bot-hold.service.js';
import { BotTurnScheduler } from './bot-turn.scheduler.js';
import { BotTurnService } from './bot-turn.service.js';
import { Escalator } from './escalator.service.js';
import { InquiryProjectService } from './inquiry-project.service.js';
import { ModelProvider } from './model-provider.service.js';
import { ProjectPromptContextLoader } from './project-prompt-context.service.js';
import { StudioAgentConfigService } from './studio-agent-config.service.js';
import { BotToolsFactory } from './tools/bot-tools.factory.js';
import { TurnCancellation } from './turn-cancellation.js';

/**
 * The customer-facing WhatsApp bot: the AI turn, its prompts and its tools. The queue worker and the
 * webhook run turns through `BotTurnService` and schedule them on the one `BotTurnScheduler`.
 */
@Module({
  imports: [
    AppointmentsModule,
    ConversationStateModule,
    ConversationsModule,
    CustomerMessagingModule,
    PaymentsModule,
    SchedulingModule,
    SettingsModule,
  ],
  controllers: [AgentStatusController],
  providers: [
    AgentStatusService,
    TurnCancellation,
    ModelProvider,
    StudioAgentConfigService,
    ProjectPromptContextLoader,
    InquiryProjectService,
    BotHoldService,
    BotToolsFactory,
    Escalator,
    BotTurnScheduler,
    BotTurnService,
  ],
  exports: [BotTurnScheduler, BotTurnService, TurnCancellation, ModelProvider],
})
export class BotModule {}
