import { Global, Module } from '@nestjs/common';
import { OutboxModule } from '../outbox/outbox.module.js';
import { GoogleBusyPort } from '../scheduling/google-busy.port.js';
import { GoogleBusyService } from './google-busy.service.js';
import { GoogleCalendarApi } from './google-calendar.api.js';
import { GoogleCalendarController } from './google-calendar.controller.js';
import { GoogleCredentialsService } from './google-credentials.service.js';
import { GoogleOutboxHandler } from './google-outbox.handler.js';
import { GoogleSyncService } from './google-sync.service.js';

/**
 * Global because scheduling reads the artist's busy time through `GoogleBusyPort` and must not import
 * this module, which implements that port.
 */
@Global()
@Module({
  imports: [OutboxModule],
  controllers: [GoogleCalendarController],
  providers: [
    GoogleCalendarApi,
    GoogleCredentialsService,
    GoogleSyncService,
    GoogleBusyService,
    GoogleOutboxHandler,
    { provide: GoogleBusyPort, useExisting: GoogleBusyService },
  ],
  exports: [GoogleSyncService, GoogleBusyPort],
})
export class GoogleCalendarModule {}
