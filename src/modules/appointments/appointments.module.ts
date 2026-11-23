import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { ActiveAppointmentService } from './active-appointment.service.js';
import { AppointmentsService } from './appointments.service.js';
import { AppointmentWriter } from './appointment.writer.js';
import { DepositLedgerService } from './deposit-ledger.service.js';
import { FreedSlotRelay } from './freed-slot.relay.js';

@Module({
  imports: [
    GoogleCalendarModule,
    ConversationStateModule,
    ProjectsModule,
    NotificationsModule,
    SettingsModule,
  ],
  controllers: [AppointmentsController],
  providers: [
    AppointmentsService,
    ActiveAppointmentService,
    AppointmentWriter,
    DepositLedgerService,
    FreedSlotRelay,
  ],
  exports: [
    AppointmentsService,
    ActiveAppointmentService,
    AppointmentWriter,
    DepositLedgerService,
    FreedSlotRelay,
  ],
})
export class AppointmentsModule {}
