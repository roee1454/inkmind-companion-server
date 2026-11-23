import { Module } from '@nestjs/common';
import { CalendarFollowingSubscriber } from './calendar-following.subscriber.js';
import { ConversationAdvanceService } from './conversation-advance.service.js';
import { ConversationFactsLoader } from './conversation-facts.loader.js';
import { ConversationReconciler } from './conversation-reconciler.service.js';
import { ConversationStateService } from './conversation-state.service.js';

@Module({
  providers: [
    ConversationStateService,
    ConversationFactsLoader,
    ConversationAdvanceService,
    ConversationReconciler,
    CalendarFollowingSubscriber,
  ],
  exports: [
    ConversationStateService,
    ConversationFactsLoader,
    ConversationAdvanceService,
    ConversationReconciler,
  ],
})
export class ConversationStateModule {}
