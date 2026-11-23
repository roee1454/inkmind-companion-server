import { Module } from '@nestjs/common';
import { OutboxModule } from '../outbox/outbox.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { DatabaseController } from './database.controller.js';
import { DatabaseService } from './database.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

@Module({
  imports: [OutboxModule, SchedulingModule],
  controllers: [DatabaseController],
  providers: [DatabaseService, RelationSchemaService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
