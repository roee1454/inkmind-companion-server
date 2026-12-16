import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import type { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { VoiceNotesService } from '../../../domain/conversations/messages/voice-notes.service.js';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { SendVoiceNoteDto } from './voice-notes.dto.js';

/** Graph's "invalid parameter" error code. */
const GRAPH_INVALID_PARAMETER = 100;

const WINDOW_MESSAGE =
  'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הקלטה.';

/**
 * A staff member records a voice note in the app and it reaches the customer as a WhatsApp voice note (BC-070): the
 * recording, in whatever format the phone made, becomes Ogg Opus with `voice: true`, and the conversation is taken over
 * as with a written message. Inside the 24-hour window it costs what a text costs (nothing; templates are what is paid).
 */
@Injectable()
export class StaffVoiceNotes {
  private readonly logger = new Logger(StaffVoiceNotes.name);
  /** Sends on their way, by the app's id: a retry waits for the first instead of sending again (BC-068). */
  private readonly inFlight = new Map<string, Promise<MessageDto>>();

  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly pending: BotTurnScheduler,
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
    private readonly voiceNotes: VoiceNotesService,
    private readonly storage: ObjectStorage,
  ) {}

  async send(
    conversationId: string,
    staff: AuthUser,
    file: Buffer | undefined,
    dto: SendVoiceNoteDto,
  ): Promise<MessageDto> {
    const clientId = dto.clientId;
    if (!clientId) return this.sendOnce(conversationId, staff, file, dto);
    const running = this.inFlight.get(clientId);
    if (running) return running;
    const sent = (async () => {
      const existing = await this.messages.findByClientId(clientId);
      if (existing) return this.conversations.toMessageDto(existing);
      return this.sendOnce(conversationId, staff, file, dto);
    })();
    this.inFlight.set(clientId, sent);
    try {
      return await sent;
    } finally {
      this.inFlight.delete(clientId);
    }
  }

  private async sendOnce(
    conversationId: string,
    staff: AuthUser,
    file: Buffer | undefined,
    dto: SendVoiceNoteDto,
  ): Promise<MessageDto> {
    const conversation = await this.messenger.load(conversationId);
    const to = this.messenger.phoneOf(conversation);
    const encoded = await this.voiceNotes.encodeStaffRecording(file);
    this.pending.cancel(conversationId);

    let wamid: string;
    try {
      const client = this.gateway.client();
      const { mediaId } = await client.uploadMedia(
        new Blob([new Uint8Array(encoded.ogg!)], { type: 'audio/ogg' }),
        'audio/ogg',
        'voice.ogg',
      );
      const send = (voice: boolean) =>
        client.sendMedia({ to, type: 'audio', mediaId, voice, replyToWamid: dto.replyToWamid });
      try {
        ({ wamid } = await send(true));
      } catch (error) {
        // A Graph version or account that does not take the voice flag answers #100; the recording still goes, as audio.
        if (!(error instanceof WhatsAppApiError && error.code === GRAPH_INVALID_PARAMETER)) throw error;
        this.logger.warn(`voice flag refused, sending as audio: ${error.message}`);
        ({ wamid } = await send(false));
      }
    } catch (error) {
      this.logger.warn(`staff voice note to ${conversationId} refused by WhatsApp: ${String(error)}`);
      throw this.messenger.failure(error, WINDOW_MESSAGE, 'שליחת ההקלטה נכשלה');
    }

    const mediaKey = `messages/${wamid}/voice.ogg`;
    await this.storage.put(mediaKey, encoded.ogg!, 'audio/ogg');
    const { message } = await this.messages.record({
      conversationId: conversation.id,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'staff',
      senderStaffId: staff.id,
      type: 'audio',
      body: '',
      status: 'sent',
      seen: true,
      timestamp: new Date(),
      replyToWamid: dto.replyToWamid,
      mediaKey,
      clientId: dto.clientId,
    });
    await this.voiceNotes.storeVoiceNote(message.id, mediaKey, encoded);
    await this.conversations.handOffToStaff(conversation.id, 'wrote', staff.id);
    // So the bot knows what staff said when the conversation is handed back; it never blocks the send.
    void this.voiceNotes
      .transcribe(message.id, mediaKey)
      .catch((error: unknown) =>
        this.logger.warn(
          `staff voice note ${message.id} not transcribed: ${String(error)}`,
        ),
      );
    return this.conversations.toMessageDto({
      ...message,
      playbackKey: `${mediaKey}.m4a`,
      audioDurationMs: encoded.durationMs,
      audioWaveform: encoded.waveform,
    });
  }
}
