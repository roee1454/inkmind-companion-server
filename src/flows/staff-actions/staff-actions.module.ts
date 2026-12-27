import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { FaqModule } from '../../domain/faq/faq.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { BookingRequestsModule } from '../../domain/booking-requests/booking-requests.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { AppointmentArtistController, ProjectArtistController } from './artist-move/artist-move.controller.js';
import { ArtistMoveService } from './artist-move/artist-move.service.js';
import { ArtistMoveTools } from './artist-move/artist-move.tools.js';
import { MediaCategoryService } from './conversation/media-category.service.js';
import {
  ConversationActionsController,
  WhatsAppStaffController,
} from './conversation/actions.controller.js';
import { ConversationActionsService } from './conversation/actions.service.js';
import { BotDraftController } from './conversation/draft.controller.js';
import { BotDraftService } from './conversation/draft.service.js';
import { ReactionService } from './conversation/reaction.service.js';
import { TemplateActionsService } from './templates/template-actions.service.js';
import { VoiceNotesController } from './voice-notes/voice-notes.controller.js';
import { StaffVoiceNotes } from './voice-notes/voice-notes.service.js';
import { ParkedQuestionsController } from './parked-questions/parked-questions.controller.js';
import { ParkedQuestionActions } from './parked-questions/parked-questions.service.js';
import { ParkedQuestionTools } from './parked-questions/parked-questions.tools.js';
import { ParkedQuestionSimulationTools } from './parked-questions/simulation.tools.js';
import { ConversationActionTools } from './conversation/actions.tools.js';
import { TemplateTools } from './templates/templates.tools.js';

@Module({
  imports: [
    AppointmentsModule,
    BookingRequestsModule,
    ConversationsModule,
    CustomersModule,
    FaqModule,
    NotificationsModule,
    ProjectsModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [
    ConversationActionsController,
    WhatsAppStaffController,
    BotDraftController,
    VoiceNotesController,
    ParkedQuestionsController,
    AppointmentArtistController,
    ProjectArtistController,
  ],
  providers: [
    ConversationActionsService,
    BotDraftService,
    MediaCategoryService,
    ReactionService,
    TemplateActionsService,
    StaffVoiceNotes,
    ParkedQuestionActions,
    ParkedQuestionTools,
    ParkedQuestionSimulationTools,
    ConversationActionTools,
    TemplateTools,
    ArtistMoveService,
    ArtistMoveTools,
  ],
})
export class StaffActionsModule {}
