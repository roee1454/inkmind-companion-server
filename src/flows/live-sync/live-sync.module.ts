import { Module } from '@nestjs/common';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { LiveModule } from '../../platform/live/live.module.js';
import { EntityLoader } from './entity.loader.js';
import { RelayService } from './relay.service.js';
import { StreamAuthService } from './stream-auth.service.js';
import { StreamGateway } from './stream.gateway.js';

/** The live stream to the apps: the change log, relayed over a WebSocket (BC-066). */
@Module({
  imports: [LiveModule, ConversationsModule],
  providers: [EntityLoader, RelayService, StreamAuthService, StreamGateway],
})
export class LiveSyncModule {}
