import { Global, Module } from '@nestjs/common';
import { EventBus } from './event-bus.service.js';
import { EventsService } from './events.service.js';
import { TableChangesService } from './table-changes.service.js';

@Global()
@Module({
  providers: [EventsService, EventBus, TableChangesService],
  exports: [EventsService, EventBus],
})
export class EventsModule {}
