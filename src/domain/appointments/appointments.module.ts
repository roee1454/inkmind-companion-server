import { Module } from '@nestjs/common';
import { GoogleCalendarApiModule } from '../../integrations/google-calendar/google-calendar-api.module.js';
import { ClosuresModule } from '../closures/closures.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { WaitlistModule } from '../waitlist/waitlist.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { ActiveAppointmentService } from './active-appointment.service.js';
import { AppointmentAvailabilityService } from './availability/availability.service.js';
import { AppointmentWriter } from './appointment-writer.service.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { ArtistChangeService } from './artist-change/artist-change.service.js';
import { CloseSessionController } from './close-session/close-session.controller.js';
import { CloseSessionService } from './close-session/close-session.service.js';
import { MoveMessenger } from './move-message/move-message.service.js';
import { GoogleBusyService } from './availability/google-busy.service.js';
import { ProjectAppointmentsController } from './project-appointments.controller.js';

@Module({
  imports: [
    ClosuresModule,
    ConversationsModule,
    GoogleCalendarApiModule,
    NotificationsModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    StaffModule,
    WaitlistModule,
    WhatsAppModule,
  ],
  controllers: [
    AppointmentsController,
    CloseSessionController,
    ProjectAppointmentsController,
  ],
  providers: [
    ActiveAppointmentService,
    AppointmentAvailabilityService,
    AppointmentWriter,
    AppointmentsService,
    ArtistChangeService,
    CloseSessionService,
    GoogleBusyService,
    MoveMessenger,
  ],
  exports: [
    ActiveAppointmentService,
    AppointmentAvailabilityService,
    AppointmentWriter,
    AppointmentsService,
    ArtistChangeService,
    CloseSessionService,
    MoveMessenger,
  ],
})
export class AppointmentsModule {}
