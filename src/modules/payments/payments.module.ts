import { Module } from '@nestjs/common';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [ConversationStateModule, SchedulingCoreModule, SettingsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
