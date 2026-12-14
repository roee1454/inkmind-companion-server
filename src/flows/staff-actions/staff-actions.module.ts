import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { AppointmentActionsController } from './appointment/actions.controller.js';
import { AppointmentSummaryService } from './conversation/summary.service.js';
import { BookingActionsService } from './appointment/booking-actions.service.js';
import {
  ConversationActionsController,
  WhatsAppStaffController,
} from './conversation/actions.controller.js';
import { ConversationActionsService } from './conversation/actions.service.js';
import { BotDraftController } from './conversation/draft.controller.js';
import { BotDraftService } from './conversation/draft.service.js';
import { HealthDeclarationActionsService } from './appointment/health-declaration-actions.service.js';
import { QuoteActionsService } from './quote/quote-actions.service.js';
import { TemplateActionsService } from './templates/template-actions.service.js';

@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    CustomersModule,
    ProjectsModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [
    ConversationActionsController,
    WhatsAppStaffController,
    AppointmentActionsController,
    BotDraftController,
  ],
  providers: [
    ConversationActionsService,
    BotDraftService,
    BookingActionsService,
    HealthDeclarationActionsService,
    AppointmentSummaryService,
    TemplateActionsService,
    QuoteActionsService,
  ],
})
export class StaffActionsModule {}
