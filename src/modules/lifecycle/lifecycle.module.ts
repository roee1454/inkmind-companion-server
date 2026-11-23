import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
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
    ConversationStateModule,
    ProjectsModule,
    SchedulingCoreModule,
    SettingsModule,
    WhatsAppCoreModule,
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
