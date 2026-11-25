import { Injectable, Logger } from '@nestjs/common';
import { SpeechToText } from '../../../integrations/audio/groq-whisper.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { BotConversationReads } from '../reads/conversation-reads.service.js';

/**
 * Transcribes a conversation's voice notes that have no text yet. Done in the turn and not in the
 * webhook, so Meta gets its answer fast. A failure never fails the turn: the message keeps its empty
 * body and the prompt falls back to a generic label for it.
 */
@Injectable()
export class BotTranscription {
  private readonly logger = new Logger(BotTranscription.name);

  constructor(
    private readonly reads: BotConversationReads,
    private readonly messages: MessagesService,
    private readonly speech: SpeechToText,
    private readonly storage: ObjectStorage,
  ) {}

  async transcribePending(conversationId: string): Promise<void> {
    for (const message of await this.reads.pendingAudio(conversationId)) {
      try {
        const mediaKey = message.mediaKey as string;
        const url = await this.storage.signedUrl(mediaKey, 300);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`media fetch failed: HTTP ${res.status}`);
        const transcript = await this.speech.transcribe(
          await res.blob(),
          mediaKey,
        );
        if (transcript)
          await this.messages.setTranscript(message.id, transcript);
      } catch (error) {
        this.logger.error(`transcribe failed message=${message.id}`, error);
      }
    }
  }
}
