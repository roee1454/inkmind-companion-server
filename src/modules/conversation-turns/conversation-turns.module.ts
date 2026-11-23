import { Module } from '@nestjs/common';
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { BotModule } from '../bot/bot.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { TurnStateModule } from './turn-state.module.js';
import { ConversationTurnQueue } from './conversation-turn.queue.js';
import { ConversationTurnWorker } from './conversation-turn.worker.js';

/**
 * Debounce, queue and worker of the bot's turns. `BotTurnRunner` is provided by the bot module (it is
 * the one that knows the AI engine); this module only needs the abstract class.
 */
@Module({
  imports: [WhatsAppCoreModule, BotModule, TurnStateModule],
  providers: [SpeechToText, ConversationTurnQueue, ConversationTurnWorker],
  exports: [TurnStateModule, ConversationTurnQueue],
})
export class ConversationTurnsModule {}
