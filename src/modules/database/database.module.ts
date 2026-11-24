import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { DatabaseController } from './database.controller.js';
import { DatabaseService } from './database.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

@Module({
  imports: [AppointmentsModule, OutboxModule],
  controllers: [DatabaseController],
  providers: [DatabaseService, RelationSchemaService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
