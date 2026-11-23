import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { ProblemDetailsFilter } from './platform/common/filters/problem-details.filter.js';
import { AppConfigModule } from './platform/config/app-config.module.js';
import { PrismaModule } from './platform/prisma/prisma.module.js';
import { AppMailModule } from './platform/mail/app-mail.module.js';
import { LinksModule } from './platform/links/links.module.js';
import { FreedSlotModule } from './modules/scheduling/freed-slot.relay.js';
import { AppointmentsModule } from './modules/appointments/appointments.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { StorageModule } from './platform/storage/storage.module.js';
import { EventsModule } from './platform/events/events.module.js';
import { EventsApiModule } from './platform/events/events-api.module.js';
import { ConversationActionsModule } from './modules/conversation-actions/conversation-actions.module.js';
import { ConversationStateModule } from './modules/conversation-state/conversation-state.module.js';
import { WhatsAppWebhookModule } from './modules/whatsapp/whatsapp-webhook.module.js';
import { ConversationsModule } from './modules/conversations/conversations.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DatabaseModule } from './modules/database/database.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { LifecycleModule } from './modules/lifecycle/lifecycle.module.js';
import { HealthDeclarationModule } from './modules/health-declaration/health-declaration.module.js';
import { LeadsModule } from './modules/leads/leads.module.js';
import { ClosuresModule } from './modules/closures/closures.module.js';
import { FaqModule } from './modules/faq/faq.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { TimeBlocksModule } from './modules/time-blocks/time-blocks.module.js';
import { WellKnownModule } from './platform/well-known/well-known.module.js';

@Module({
  imports: [
    AppConfigModule,
    FreedSlotModule,
    PrismaModule,
    LinksModule,
    AppMailModule,
    StorageModule,
    EventsModule,
    NotificationsModule,
    AuthModule,
    HealthModule,
    StaffModule,
    SettingsModule,
    OnboardingModule,
    FaqModule,
    ClosuresModule,
    CustomersModule,
    AnalyticsModule,
    AssistantModule,
    HealthDeclarationModule,
    LeadsModule,
    LifecycleModule,
    ProjectsModule,
    AppointmentsModule,
    PaymentsModule,
    DatabaseModule,
    ConversationStateModule,
    ConversationsModule,
    WhatsAppWebhookModule,
    ConversationActionsModule,
    DevicesModule,
    EventsApiModule,
    TimeBlocksModule,
    WellKnownModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
