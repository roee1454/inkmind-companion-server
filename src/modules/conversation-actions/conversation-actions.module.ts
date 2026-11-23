import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { AppointmentActionsController } from './appointment-actions.controller.js';
import { QuoteActionsService } from './quote-actions.service.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { AppointmentSummaryService } from './appointment-summary.service.js';
import { BookingActionsService } from './booking-actions.service.js';
import {
  ConversationActionsController,
  WhatsAppStaffController,
} from './conversation-actions.controller.js';
import { ConversationActionsService } from './conversation-actions.service.js';
import { CustomerMessenger } from './customer-messenger.js';
import { HealthDeclarationActionsService } from './health-declaration-actions.service.js';
import { TemplateActionsService } from './template-actions.service.js';

@Module({
  imports: [
    GoogleCalendarModule,
    AppointmentsModule,
    BotModule,
    ConversationStateModule,
    ConversationsModule,
    ProjectsModule,
    SchedulingCoreModule,
    SettingsModule,
    WhatsAppCoreModule,
  ],
  controllers: [
    ConversationActionsController,
    WhatsAppStaffController,
    AppointmentActionsController,
  ],
  providers: [
    CustomerMessenger,
    ConversationActionsService,
    BookingActionsService,
    HealthDeclarationActionsService,
    AppointmentSummaryService,
    TemplateActionsService,
    QuoteActionsService,
  ],
  /** The assistant sends on staff's behalf through the same messenger. */
  exports: [CustomerMessenger],
})
export class ConversationActionsModule {}
