import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { AppointmentActionsController } from './appointment-actions.controller.js';
import { QuoteActionsService } from './quote-actions.service.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { AppointmentSummaryService } from './appointment-summary.service.js';
import { BookingActionsService } from './booking-actions.service.js';
import {
  ConversationActionsController,
  WhatsAppStaffController,
} from './conversation-actions.controller.js';
import { ConversationActionsService } from './conversation-actions.service.js';
import { HealthDeclarationActionsService } from './health-declaration-actions.service.js';
import { TemplateActionsService } from './template-actions.service.js';

@Module({
  imports: [
    GoogleCalendarModule,
    AppointmentsModule,
    BotModule,
    ConversationsModule,
    ProjectsModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [
    ConversationActionsController,
    WhatsAppStaffController,
    AppointmentActionsController,
  ],
  providers: [
    ConversationActionsService,
    BookingActionsService,
    HealthDeclarationActionsService,
    AppointmentSummaryService,
    TemplateActionsService,
    QuoteActionsService,
  ],
})
export class ConversationActionsModule {}
