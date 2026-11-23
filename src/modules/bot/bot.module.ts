import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { BotTurnRunner } from '../conversation-turns/bot-turn-runner.js';
import { TurnStateModule } from '../conversation-turns/turn-state.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { AgentStatusController } from './agent-status.controller.js';
import { AgentStatusService } from './agent-status.service.js';
import { BotHoldService } from './bot-hold.service.js';
import { BotTurnService } from './bot-turn.service.js';
import { Escalator } from './escalator.service.js';
import { InquiryProjectService } from './inquiry-project.service.js';
import { ModelProvider } from './model-provider.service.js';
import { ProjectPromptContextLoader } from './project-prompt-context.service.js';
import { StudioAgentConfigService } from './studio-agent-config.service.js';
import { BotToolsFactory } from './tools/bot-tools.factory.js';
import { TurnCancellation } from './turn-cancellation.js';

/**
 * The customer-facing WhatsApp bot: the AI turn, its prompts and its tools. Provides `BotTurnRunner`, which
 * the queue worker and the webhook call without knowing the engine.
 */
@Module({
  imports: [
    AppointmentsModule,
    ConversationStateModule,
    ConversationsModule,
    PaymentsModule,
    SchedulingModule,
    SettingsModule,
    TurnStateModule,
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
    BotHoldService,
    BotToolsFactory,
    Escalator,
    BotTurnService,
    { provide: BotTurnRunner, useExisting: BotTurnService },
  ],
  exports: [BotTurnRunner, BotTurnService, TurnCancellation, ModelProvider],
})
export class BotModule {}
