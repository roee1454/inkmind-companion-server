import { Module } from '@nestjs/common';
import { ChangeFeed } from './change-feed.service.js';
import { ChangeLogService } from './change-log.service.js';

/** The change log the database triggers write, and the signal that it grew (BC-067). */
@Module({
  providers: [ChangeLogService, ChangeFeed],
  exports: [ChangeLogService, ChangeFeed],
})
export class LiveModule {}
