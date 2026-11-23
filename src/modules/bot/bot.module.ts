import { Module } from '@nestjs/common';
import { BotTurnRunner } from '../conversation-turns/bot-turn-runner.js';
import { BotTurnService } from './bot-turn.service.js';

/** The customer-facing WhatsApp bot. Grows to the AI engine, prompts and booking tools in P4c. */
@Module({
  providers: [{ provide: BotTurnRunner, useClass: BotTurnService }],
  exports: [BotTurnRunner],
})
export class BotModule {}
