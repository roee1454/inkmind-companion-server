import { Module } from '@nestjs/common';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { CloseSessionController } from './close-session.controller.js';
import { CloseSessionService } from './close-session.service.js';
import { ProjectAppointmentsController } from './project-appointments.controller.js';
import { AppointmentsController } from './appointments.controller.js';
import { ActiveAppointmentService } from './active-appointment.service.js';
import { AppointmentWriter } from './appointment.writer.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [
    PaymentsModule,
    ProjectsModule,
    WaitlistModule,
    ConversationsModule,
    GoogleCalendarModule,
    NotificationsModule,
    SettingsModule,
  ],
  controllers: [
    AppointmentsController,
    CloseSessionController,
    ProjectAppointmentsController,
  ],
  providers: [
    AppointmentsService,
    ActiveAppointmentService,
    CloseSessionService,
    AppointmentWriter,
  ],
  exports: [
    AppointmentsService,
    ActiveAppointmentService,
    CloseSessionService,
    AppointmentWriter,
  ],
})
export class AppointmentsModule {}
