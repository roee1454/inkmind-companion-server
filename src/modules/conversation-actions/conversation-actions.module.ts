import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { CustomerMessagingModule } from '../customer-messaging/customer-messaging.module.js';
import { ConversationTurnsModule } from '../conversation-turns/conversation-turns.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { AppointmentActionsController } from './appointment-actions.controller.js';
import { QuoteActionsService } from './quote-actions.service.js';
import { HealthDeclarationModule } from '../health-declaration/health-declaration.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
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
    AppointmentsModule,
    BotModule,
    ConversationStateModule,
    ConversationsModule,
    ConversationTurnsModule,
    HealthDeclarationModule,
    CustomerMessagingModule,
    ProjectsModule,
    SchedulingModule,
    SettingsModule,
    WhatsAppCoreModule,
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
