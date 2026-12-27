import { Module } from '@nestjs/common';
import { GoogleCalendarApiModule } from '../../integrations/google-calendar/google-calendar-api.module.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { GoogleCalendarController } from './google-sync.controller.js';
import { GoogleOutboxWorker } from './google-outbox.worker.js';
import { GoogleSyncTools } from './google-sync.tools.js';
import { GoogleSyncService } from './google-sync.service.js';

@Module({
  imports: [
    AppointmentsModule,
    GoogleCalendarApiModule,
    NotificationsModule,
    OutboxModule,
    StaffModule,
  ],
  controllers: [GoogleCalendarController],
  providers: [GoogleSyncService, GoogleOutboxWorker, GoogleSyncTools],
})
export class GoogleSyncModule {}
