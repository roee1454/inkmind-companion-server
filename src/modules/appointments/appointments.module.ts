import { Module } from '@nestjs/common';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { ActiveAppointmentService } from './active-appointment.service.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [
    WaitlistModule,
    ConversationsModule,
    GoogleCalendarModule,
    SchedulingCoreModule,
    NotificationsModule,
    SettingsModule,
  ],
  controllers: [AppointmentsController],
  providers: [AppointmentsService, ActiveAppointmentService],
  exports: [AppointmentsService, ActiveAppointmentService],
})
export class AppointmentsModule {}
