import { Module } from '@nestjs/common';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { AnthropicModule } from '../../integrations/anthropic/anthropic.module.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { TimeBlocksModule } from '../../domain/time-blocks/time-blocks.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { AssistantActionStore } from './actions/action-store.service.js';
import { AssistantActionsService } from './actions/actions.service.js';
import { AssistantAgentService } from './agent/agent.service.js';
import { AssistantCalendarReads } from './reads/calendar-reads.service.js';
import { AssistantConversationReads } from './reads/conversation-reads.service.js';
import { AssistantCustomerReads } from './reads/customer-reads.service.js';
import { AssistantMoneyReads } from './reads/money-reads.service.js';
import { AssistantConversationsService } from './assistant-conversations.service.js';
import { AssistantMessageSender } from './actions/message-sender.service.js';
import { AssistantToolRegistry } from './agent/tool-registry.service.js';
import { AssistantController } from './assistant.controller.js';
import { AnalyticsAssistantTools } from './tools/analytics.tools.js';
import { CalendarCommitsService } from './tools/calendar/calendar-commits.service.js';
import { CalendarReadAssistantTools } from './tools/calendar/calendar-read.tools.js';
import { CalendarAssistantTools } from './tools/calendar/calendar.tools.js';
import { ConversationReadAssistantTools } from './tools/conversation-read.tools.js';
import { CustomersAssistantTools } from './tools/customers.tools.js';
import { MessagingAssistantTools } from './tools/messaging.tools.js';
import { PaymentsAssistantTools } from './tools/payments.tools.js';
import { ProjectsAssistantTools } from './tools/projects.tools.js';
import { StaffAssistantTools } from './tools/staff.tools.js';
import { WaitlistAssistantTools } from './tools/waitlist.tools.js';
import { WaitlistMatcherService } from './tools/waitlist-matcher.service.js';

@Module({
  imports: [
    WaitlistModule,
    AnthropicModule,
    AppointmentsModule,
    ConversationsModule,
    CustomersModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    TimeBlocksModule,
    WhatsAppModule,
  ],
  controllers: [AssistantController],
  providers: [
    AssistantActionStore,
    AssistantActionsService,
    AssistantAgentService,
    AssistantCalendarReads,
    AssistantConversationReads,
    AssistantConversationsService,
    AssistantCustomerReads,
    AssistantMoneyReads,
    AssistantMessageSender,
    AssistantToolRegistry,
    WaitlistMatcherService,
    CalendarCommitsService,
    AnalyticsAssistantTools,
    CalendarAssistantTools,
    CalendarReadAssistantTools,
    ConversationReadAssistantTools,
    CustomersAssistantTools,
    MessagingAssistantTools,
    PaymentsAssistantTools,
    ProjectsAssistantTools,
    StaffAssistantTools,
    WaitlistAssistantTools,
  ],
})
export class AssistantModule {}
