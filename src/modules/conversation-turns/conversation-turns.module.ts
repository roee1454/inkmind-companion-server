import { Module } from '@nestjs/common';
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { BotModule } from '../bot/bot.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { ConversationTurnQueue } from './conversation-turn.queue.js';
import { ConversationTurnWorker } from './conversation-turn.worker.js';

/**
 * The queue and worker of the bot's turns (voice notes are transcribed here, then the bot answers).
 */
@Module({
  imports: [WhatsAppCoreModule, BotModule],
  providers: [SpeechToText, ConversationTurnQueue, ConversationTurnWorker],
  exports: [ConversationTurnQueue],
})
export class ConversationTurnsModule {}
