import { Injectable, Logger } from '@nestjs/common';
import { VoiceNotesService } from '../../../domain/conversations/messages/voice-notes.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';

/**
 * B-01: voice notes become text before the turn reads them (Groq Whisper, the transcription the studio already uses).
 * Done in the turn and not in the webhook, so Meta gets its answer fast. The text goes to `transcript`, which only the
 * bot reads (BC-070). A failure never fails the turn: the note stays unheard and the runner asks the customer to write.
 * A staff voice note is transcribed when it is sent; one that failed then is tried again here.
 */
@Injectable()
export class EngineTranscriber {
  private readonly logger = new Logger(EngineTranscriber.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly voiceNotes: VoiceNotesService,
  ) {}

  async transcribePending(conversationId: string): Promise<void> {
    const pending = await this.prisma.message.findMany({
      where: {
        conversationId,
        type: 'audio',
        // An audio file (a song, a forwarded recording) is not the customer speaking (BC-077).
        platformKind: null,
        transcript: null,
        mediaKey: { not: null },
      },
      orderBy: { timestamp: 'asc' },
      select: { id: true, mediaKey: true },
    });
    for (const message of pending) {
      try {
        await this.voiceNotes.transcribe(message.id, message.mediaKey!);
      } catch (error) {
        this.logger.error(`transcribe failed message=${message.id}`, error);
      }
    }
  }
}
