import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { MediaCategoryService } from './conversation/media-category.service.js';
import {
  ConversationActionsController,
  WhatsAppStaffController,
} from './conversation/actions.controller.js';
import { ConversationActionsService } from './conversation/actions.service.js';
import { BotDraftController } from './conversation/draft.controller.js';
import { BotDraftService } from './conversation/draft.service.js';
import { TemplateActionsService } from './templates/template-actions.service.js';
import { VoiceNotesController } from './voice-notes/voice-notes.controller.js';
import { StaffVoiceNotes } from './voice-notes/voice-notes.service.js';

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
    BotDraftController,
    VoiceNotesController,
  ],
  providers: [
    ConversationActionsService,
    BotDraftService,
    MediaCategoryService,
    TemplateActionsService,
    StaffVoiceNotes,
  ],
})
export class StaffActionsModule {}
