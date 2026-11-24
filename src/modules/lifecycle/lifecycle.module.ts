import { Module } from '@nestjs/common';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { LifecycleAppointmentsService } from './lifecycle-appointments.service.js';
import { LifecycleMessageDispatcher } from './lifecycle-message.dispatcher.js';
import { LifecycleQueue } from './lifecycle-message.queue.js';
import { LifecycleProjectsService } from './lifecycle-projects.service.js';
import { LifecycleController } from './lifecycle.controller.js';
import { LifecycleService } from './lifecycle.service.js';
import { LifecycleWorker } from './lifecycle.worker.js';

@Module({
  imports: [
    AppointmentsModule,
    BotModule,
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
    LifecycleProjectsService,
    LifecycleService,
    LifecycleWorker,
  ],
  exports: [LifecycleService],
})
export class LifecycleModule {}
