import { Module } from '@nestjs/common';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { DatabaseController } from './database.controller.js';
import { DatabaseService } from './database.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

@Module({
  imports: [SchedulingCoreModule],
  controllers: [DatabaseController],
  providers: [DatabaseService, RelationSchemaService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
