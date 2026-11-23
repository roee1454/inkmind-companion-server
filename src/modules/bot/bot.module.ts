import { Module } from '@nestjs/common';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { BotTurnRunner } from '../conversation-turns/bot-turn-runner.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { AgentStatusController } from './agent-status.controller.js';
import { AgentStatusService } from './agent-status.service.js';
import { BotAppointmentsService } from './bot-appointments.service.js';
import { BotTurnService } from './bot-turn.service.js';
import { Escalator } from './escalator.service.js';
import { GoogleBusyPort } from './google-busy.port.js';
import { GoogleBusyService } from '../google-calendar/google-busy.service.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { InquiryProjectService } from './inquiry-project.service.js';
import { AnthropicModule } from '../../integrations/anthropic/anthropic.module.js';
import { ProjectPromptContextLoader } from './project-prompt-context.service.js';
import { StudioAgentConfigService } from './studio-agent-config.service.js';
import { BotToolsFactory } from './tools/bot-tools.factory.js';

/**
 * The customer-facing WhatsApp bot: the AI turn, its prompts and its tools. Provides `BotTurnRunner`, which
 * the queue worker and the webhook call without knowing the engine.
 */
@Module({
  imports: [
    WaitlistModule,
    AnthropicModule,
    AppointmentsModule,
    GoogleCalendarModule,
    ClosuresModule,
    ConversationsModule,
    PaymentsModule,
    SchedulingCoreModule,
    SettingsModule,
    WhatsAppCoreModule,
  ],
  controllers: [AgentStatusController],
  providers: [
    AgentStatusService,
    StudioAgentConfigService,
    ProjectPromptContextLoader,
    InquiryProjectService,
    BotAppointmentsService,
    BotToolsFactory,
    Escalator,
    { provide: GoogleBusyPort, useExisting: GoogleBusyService },
    BotTurnService,
    { provide: BotTurnRunner, useExisting: BotTurnService },
  ],
  exports: [BotTurnRunner, BotTurnService, BotAppointmentsService],
})
export class BotModule {}
