import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { OutboxModule } from '../../platform/outbox/outbox.module.js';
import { DataDeletionController } from './data-deletion.controller.js';
import { DataDeletionService } from './data-deletion.service.js';
import { DeleteBlockersService } from './delete-blockers.service.js';
import { DeleteTargetService } from './delete-target.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    CustomersModule,
    OutboxModule,
  ],
  controllers: [DataDeletionController],
  providers: [
    DataDeletionService,
    DeleteBlockersService,
    DeleteTargetService,
    RelationSchemaService,
  ],
})
export class DataDeletionModule {}
