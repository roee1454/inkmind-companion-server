import { Module } from '@nestjs/common';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { LifecycleAppointmentsService } from './lifecycle-appointments.service.js';
import { LifecycleCleanupService } from './lifecycle-cleanup.service.js';
import { LifecycleDeliveryService } from './lifecycle-delivery.service.js';
import { LifecycleMessageDispatcher } from './lifecycle-message-dispatcher.service.js';
import { LifecycleQueue } from './lifecycle-message.queue.js';
import { LifecycleProjectsService } from './lifecycle-projects.service.js';
import { LifecycleRemindersService } from './lifecycle-reminders.service.js';
import { LifecycleController } from './lifecycle.controller.js';
import { LifecycleService } from './lifecycle.service.js';
import { LifecycleWorker } from './lifecycle.worker.js';

@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    ProjectsModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [LifecycleController],
  providers: [
    LifecycleQueue,
    LifecycleMessageDispatcher,
    LifecycleAppointmentsService,
    LifecycleCleanupService,
    LifecycleDeliveryService,
    LifecycleProjectsService,
    LifecycleRemindersService,
    LifecycleService,
    LifecycleWorker,
  ],
  exports: [LifecycleService],
})
export class LifecycleModule {}
