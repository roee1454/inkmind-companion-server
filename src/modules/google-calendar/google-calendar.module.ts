import { Module } from '@nestjs/common';
import { OutboxModule } from '../../infra/outbox/outbox.module.js';
import { GoogleBusyService } from './google-busy.service.js';
import { GoogleCalendarApi } from './google-calendar.api.js';
import { GoogleCalendarController } from './google-calendar.controller.js';
import { GoogleCredentialsService } from './google-credentials.service.js';
import { GoogleOutboxHandler } from './google-outbox.handler.js';
import { GoogleSyncService } from './google-sync.service.js';

/** Imports nothing of the calendar or the bot: they import it (to push appointments, to read busy time). */
@Module({
  imports: [OutboxModule],
  controllers: [GoogleCalendarController],
  providers: [
    GoogleCalendarApi,
    GoogleCredentialsService,
    GoogleSyncService,
    GoogleBusyService,
    GoogleOutboxHandler,
  ],
  exports: [GoogleSyncService, GoogleBusyService],
})
export class GoogleCalendarModule {}
