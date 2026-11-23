import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { OutboxModule } from '../../infra/outbox/outbox.module.js';
import { DatabaseController } from './database.controller.js';
import { DatabaseService } from './database.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

@Module({
  imports: [OutboxModule, AppointmentsModule],
  controllers: [DatabaseController],
  providers: [DatabaseService, RelationSchemaService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
