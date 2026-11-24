import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { ProblemDetailsFilter } from './platform/common/filters/problem-details.filter.js';
import { CryptoModule } from './platform/common/crypto/crypto.module.js';
import { AppConfigModule } from './platform/config/app-config.module.js';
import { PrismaModule } from './platform/prisma/prisma.module.js';
import { AppMailModule } from './platform/mail/app-mail.module.js';
import { LinksModule } from './platform/links/links.module.js';
import { GoogleSyncModule } from './flows/google-sync/google-sync.module.js';
import { AppointmentsModule } from './domain/appointments/appointments.module.js';
import { PaymentsModule } from './domain/payments/payments.module.js';
import { ProjectsModule } from './domain/projects/projects.module.js';
import { AuthModule } from './domain/auth/auth.module.js';
import { StorageModule } from './platform/storage/storage.module.js';
import { EventsModule } from './platform/events/events.module.js';
import { EventsApiModule } from './platform/events/events-api.module.js';
import { ConversationActionsModule } from './modules/conversation-actions/conversation-actions.module.js';
import { ConversationTurnsModule } from './modules/conversation-turns/conversation-turns.module.js';
import { WhatsAppWebhookModule } from './flows/whatsapp-webhook/whatsapp-webhook.module.js';
import { ViewsModule } from './domain/views/views.module.js';
import { ConversationsModule } from './domain/conversations/conversations.module.js';
import { CustomersModule } from './domain/customers/customers.module.js';
import { DataDeletionModule } from './flows/data-deletion/data-deletion.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { LifecycleModule } from './flows/lifecycle/lifecycle.module.js';
import { HealthDeclarationModule } from './flows/health-declaration/health-declaration.module.js';
import { ClosuresModule } from './domain/closures/closures.module.js';
import { FaqModule } from './domain/faq/faq.module.js';
import { NotificationsModule } from './domain/notifications/notifications.module.js';
import { OnboardingModule } from './flows/onboarding/onboarding.module.js';
import { SettingsModule } from './domain/settings/settings.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { StaffModule } from './domain/staff/staff.module.js';
import { TimeBlocksModule } from './domain/time-blocks/time-blocks.module.js';
import { WellKnownModule } from './platform/well-known/well-known.module.js';

@Module({
  imports: [
    AppConfigModule,
    CryptoModule,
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
    AssistantModule,
    HealthDeclarationModule,
    LifecycleModule,
    ProjectsModule,
    AppointmentsModule,
    PaymentsModule,
    DataDeletionModule,
    ConversationsModule,
    ViewsModule,
    GoogleSyncModule,
    WhatsAppWebhookModule,
    ConversationTurnsModule,
    ConversationActionsModule,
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
