import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { SpeechToText } from '../../../integrations/audio/groq-whisper.service.js';
import {
  encodeVoiceNote,
  type VoiceNoteFiles,
} from '../../../integrations/audio/voice-codec.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { MessagesService } from './messages.service.js';

/** WhatsApp's own limit for an audio file. */
export const MAX_VOICE_NOTE_BYTES = 16 * 1024 * 1024;

/** Where a voice note's playable copy is kept: beside the original. */
export const playbackKeyOf = (mediaKey: string) => `${mediaKey}.m4a`;

/**
 * Voice notes (BC-070): the copy every phone can play with its length and waveform, the encoding of a staff recording
 * for WhatsApp, and the transcript only the bot reads.
 */
@Injectable()
export class VoiceNotesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(VoiceNotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly storage: ObjectStorage,
    private readonly speech: SpeechToText,
  ) {}

  /** Voice notes stored before players existed get theirs, in the background, one at a time. */
  onApplicationBootstrap(): void {
    void this.prepareMissing();
  }

  /**
   * Makes the playable copy, length and waveform of a voice note a customer sent. Runs after the message is stored and
   * never throws: without it the app plays the original file, which every phone but an iPhone can.
   */
  async prepare(messageId: string): Promise<void> {
    try {
      const message = await this.prisma.message.findUnique({
        where: { id: messageId },
        select: { type: true, mediaKey: true, playbackKey: true },
      });
      if (message?.type !== 'audio' || !message.mediaKey || message.playbackKey)
        return;
      const file = await this.storage.get(message.mediaKey);
      if (!file) return;
      const encoded = await encodeVoiceNote(file.body, { forWhatsApp: false });
      await this.storeVoiceNote(messageId, message.mediaKey, encoded);
    } catch (error) {
      this.logger.warn(
        `voice note ${messageId} has no player copy: ${String(error)}`,
      );
    }
  }

  /** A staff recording, in whatever format the app recorded, encoded for WhatsApp and for the players. */
  async encodeStaffRecording(
    bytes: Buffer | undefined,
  ): Promise<VoiceNoteFiles> {
    if (!bytes?.length) throw domainError('file_required');
    if (bytes.length > MAX_VOICE_NOTE_BYTES)
      throw domainError('voice_note_too_large');
    try {
      return await encodeVoiceNote(bytes, { forWhatsApp: true });
    } catch (error) {
      this.logger.warn(`staff recording unreadable: ${String(error)}`);
      throw domainError('voice_note_unreadable');
    }
  }

  /** Keeps the playable copy beside the original and records it on the message. */
  async storeVoiceNote(
    messageId: string,
    mediaKey: string,
    encoded: VoiceNoteFiles,
  ): Promise<void> {
    const playbackKey = playbackKeyOf(mediaKey);
    await this.storage.put(playbackKey, encoded.m4a, 'audio/mp4');
    await this.messages.setVoiceNote(messageId, {
      playbackKey,
      audioDurationMs: encoded.durationMs,
      audioWaveform: encoded.waveform,
    });
  }

  /**
   * Transcribes a voice note for the bot (Groq Whisper). An empty answer leaves the transcript unset, so a later turn
   * tries again; a failure throws for the caller to log.
   */
  async transcribe(messageId: string, mediaKey: string): Promise<void> {
    const file = await this.storage.get(mediaKey);
    if (!file) throw new Error(`no file at ${mediaKey}`);
    const text = await this.speech.transcribe(
      new Blob([new Uint8Array(file.body)], { type: file.contentType }),
      mediaKey,
    );
    if (text.trim()) await this.messages.setTranscript(messageId, text.trim());
  }

  private async prepareMissing(): Promise<void> {
    try {
      const missing = await this.prisma.message.findMany({
        where: { type: 'audio', mediaKey: { not: null }, playbackKey: null },
        orderBy: { timestamp: 'desc' },
        select: { id: true },
      });
      for (const { id } of missing) await this.prepare(id);
    } catch (error) {
      this.logger.warn(`voice note backfill stopped: ${String(error)}`);
    }
  }
}
