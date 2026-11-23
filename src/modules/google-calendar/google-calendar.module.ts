import { Module } from '@nestjs/common';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { GoogleBusyService } from './google-busy.service.js';
import { GoogleCalendarApiModule } from '../../integrations/google-calendar/google-calendar-api.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { GoogleCalendarController } from './google-calendar.controller.js';
import { GoogleOutboxHandler } from './google-outbox.handler.js';
import { GoogleSyncService } from './google-sync.service.js';

/** Imports nothing of the calendar or the bot: they import it (to push appointments, to read busy time). */
@Module({
  imports: [GoogleCalendarApiModule, OutboxModule, StaffModule],
  controllers: [GoogleCalendarController],
  providers: [GoogleSyncService, GoogleBusyService, GoogleOutboxHandler],
  exports: [GoogleSyncService, GoogleBusyService],
})
export class GoogleCalendarModule {}
