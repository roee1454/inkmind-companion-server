import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { ProblemDetailsFilter } from './platform/common/filters/problem-details.filter.js';
import { AppConfigModule } from './platform/config/app-config.module.js';
import { PrismaModule } from './platform/prisma/prisma.module.js';
import { AppMailModule } from './platform/mail/app-mail.module.js';
import { LinksModule } from './platform/links/links.module.js';
import { McpToolsModule } from './platform/mcp/mcp-tools.module.js';
import { GoogleSyncModule } from './flows/google-sync/google-sync.module.js';
import { AppointmentsModule } from './domain/appointments/appointments.module.js';
import { BookingRequestsModule } from './domain/booking-requests/booking-requests.module.js';
import { PaymentsModule } from './domain/payments/payments.module.js';
import { ProjectsModule } from './domain/projects/projects.module.js';
import { AuthModule } from './domain/auth/auth.module.js';
import { StorageModule } from './platform/storage/storage.module.js';
import { EventsModule } from './platform/events/events.module.js';
import { EventsApiModule } from './platform/events/events-api.module.js';
import { StaffActionsModule } from './flows/staff-actions/staff-actions.module.js';
import { BookingEngineModule } from './flows/booking-engine/booking-engine.module.js';
import { WhatsAppWebhookModule } from './flows/whatsapp-webhook/whatsapp-webhook.module.js';
import { ViewsModule } from './domain/views/views.module.js';
import { ConversationsModule } from './domain/conversations/conversations.module.js';
import { CustomersModule } from './domain/customers/customers.module.js';
import { LifecycleModule } from './flows/lifecycle/lifecycle.module.js';
import { CostsModule } from './domain/costs/costs.module.js';
import { HealthDeclarationModule } from './flows/health-declaration/health-declaration.module.js';
import { ClosuresModule } from './domain/closures/closures.module.js';
import { FaqModule } from './domain/faq/faq.module.js';
import { NotificationsModule } from './domain/notifications/notifications.module.js';
import { OnboardingModule } from './flows/onboarding/onboarding.module.js';
import { SettingsModule } from './domain/settings/settings.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { StaffModule } from './domain/staff/staff.module.js';
import { TimeBlocksModule } from './domain/time-blocks/time-blocks.module.js';
import { DevToolsModule } from './flows/dev-tools/dev-tools.module.js';
import { McpModule } from './flows/mcp/mcp.module.js';
import { WellKnownModule } from './platform/well-known/well-known.module.js';
import { LiveSyncModule } from './flows/live-sync/live-sync.module.js';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    LinksModule,
    McpToolsModule,
    AppMailModule,
    StorageModule,
    EventsModule,
    NotificationsModule,
    AuthModule,
    HealthModule,
    StaffModule,
    SettingsModule,
    CostsModule,
    OnboardingModule,
    FaqModule,
    ClosuresModule,
    CustomersModule,
    HealthDeclarationModule,
    LifecycleModule,
    ProjectsModule,
    AppointmentsModule,
    BookingRequestsModule,
    PaymentsModule,
    ConversationsModule,
    ViewsModule,
    GoogleSyncModule,
    WhatsAppWebhookModule,
    BookingEngineModule,
    StaffActionsModule,
    EventsApiModule,
    TimeBlocksModule,
    WellKnownModule,
    LiveSyncModule,
    McpModule,
    DevToolsModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
