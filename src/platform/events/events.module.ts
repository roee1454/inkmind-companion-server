import { Global, Module } from '@nestjs/common';
import { EventBus } from './event-bus.service.js';
import { EventsService } from './events.service.js';

@Global()
@Module({
  providers: [EventsService, EventBus],
  exports: [EventsService, EventBus],
})
export class EventsModule {}
