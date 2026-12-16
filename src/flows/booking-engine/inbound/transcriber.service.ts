import { Injectable, Logger } from '@nestjs/common';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { SpeechToText } from '../../../integrations/audio/groq-whisper.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';

/**
 * B-01: the customer's voice notes become text before the turn reads them (Groq Whisper, the transcription the
 * studio already uses). Done in the turn and not in the webhook, so Meta gets its answer fast. A failure never
 * fails the turn: the note keeps its empty body and the runner asks the customer to write instead.
 */
@Injectable()
export class EngineTranscriber {
  private readonly logger = new Logger(EngineTranscriber.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly speech: SpeechToText,
    private readonly storage: ObjectStorage,
  ) {}

  async transcribePending(conversationId: string): Promise<void> {
    const pending = await this.prisma.message.findMany({
      where: { conversationId, direction: 'inbound', type: 'audio', body: '', mediaKey: { not: null } },
      orderBy: { timestamp: 'asc' },
      select: { id: true, mediaKey: true },
    });
    for (const message of pending) {
      try {
        const url = await this.storage.signedUrl(message.mediaKey!, 300);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`media fetch failed: HTTP ${res.status}`);
        const transcript = await this.speech.transcribe(await res.blob(), message.mediaKey!);
        if (transcript.trim()) await this.messages.setTranscript(message.id, transcript.trim());
      } catch (error) {
        this.logger.error(`transcribe failed message=${message.id}`, error);
      }
    }
  }
}
