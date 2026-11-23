import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { ActiveAppointmentService } from './active-appointment.service.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [
    GoogleCalendarModule,
    ConversationStateModule,
    SchedulingCoreModule,
    NotificationsModule,
    SettingsModule,
  ],
  controllers: [AppointmentsController],
  providers: [AppointmentsService, ActiveAppointmentService],
  exports: [AppointmentsService, ActiveAppointmentService],
})
export class AppointmentsModule {}
