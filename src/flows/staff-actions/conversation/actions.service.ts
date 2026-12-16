import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import type { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import type {
  ConnectionStatusDto,
  PauseBotDto,
  ResumeBotDto,
  SendMessageDto,
} from './actions.dto.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';

/** Staff takeover, messages and bot hand-back for a conversation. */
@Injectable()
export class ConversationActionsService {
  private readonly logger = new Logger(ConversationActionsService.name);
  /** Sends still on their way to WhatsApp, by the app's id: a retry waits for the first instead of sending again. */
  private readonly inFlight = new Map<string, Promise<MessageDto>>();

  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly pending: BotTurnScheduler,
    private readonly bus: EventBus,
    private readonly conversations: ConversationsService,
    private readonly storage: ObjectStorage,
    private readonly messages: MessagesService,
  ) {}

  connectionStatus(): ConnectionStatusDto {
    return { configured: this.gateway.isConfigured() };
  }

  /**
   * Sends a staff message (text or a file) and takes the conversation over. With the app's `clientId`, a send that
   * was already made (or is on its way) answers with that message instead of sending again (BC-068): a retry after a
   * lost answer cannot reach the customer twice. One API instance, so the in-flight map is enough for the race.
   */
  async sendMessage(
    conversationId: string,
    staff: AuthUser,
    dto: SendMessageDto,
  ): Promise<MessageDto> {
    const clientId = dto.clientId;
    if (!clientId) return this.send(conversationId, staff, dto);
    const running = this.inFlight.get(clientId);
    if (running) return running;
    const sent = (async () => {
      const existing = await this.messages.findByClientId(clientId);
      if (existing) return this.conversations.toMessageDto(existing);
      return this.send(conversationId, staff, dto);
    })();
    this.inFlight.set(clientId, sent);
    try {
      return await sent;
    } finally {
      this.inFlight.delete(clientId);
    }
  }

  private async send(
    conversationId: string,
    staff: AuthUser,
    dto: SendMessageDto,
  ): Promise<MessageDto> {
    this.pending.cancel(conversationId);
    const conversation = await this.messenger.load(conversationId);
    const to = this.messenger.phoneOf(conversation);
    const client = this.gateway.client();
    const windowMessage =
      'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הודעה חופשית.';

    let wamid: string;
    let type: MessageType = 'text';
    let mediaKey: string | undefined;
    try {
      if (dto.mediaData) {
        const bytes = Buffer.from(dto.mediaData.base64, 'base64');
        const { mediaId } = await client.uploadMedia(
          new Blob([new Uint8Array(bytes)], { type: dto.mediaData.mimeType }),
          dto.mediaData.mimeType,
        );
        const mime = dto.mediaData.mimeType.toLowerCase();
        type = mime.startsWith('image/')
          ? 'image'
          : mime.startsWith('audio/')
            ? 'audio'
            : mime.startsWith('video/')
              ? 'video'
              : 'document';
        ({ wamid } = await client.sendMedia({
          to,
          type: type as 'image' | 'audio' | 'video' | 'document',
          mediaId,
          caption: dto.body || undefined,
          filename: dto.mediaData.filename,
          replyToWamid: dto.replyToWamid ?? undefined,
        }));
        mediaKey = `messages/${wamid}/${dto.mediaData.filename}`;
        await this.storage.put(mediaKey, bytes, dto.mediaData.mimeType);
      } else {
        if (!dto.body.trim()) throw domainError('empty_message');
        ({ wamid } = await client.sendText({
          to,
          body: dto.body,
          replyToWamid: dto.replyToWamid ?? undefined,
        }));
      }
    } catch (error) {
      if (
        error instanceof WhatsAppApiError ||
        (error instanceof Error && !('getStatus' in error))
      )
        throw this.messenger.failure(
          error,
          windowMessage,
          'שליחת ההודעה נכשלה',
        );
      throw error;
    }

    const message = await this.messenger.store(
      conversation.id,
      wamid,
      dto.body || '',
      type,
      {
        senderType: 'staff',
        senderStaffId: staff.id,
        replyToWamid: dto.replyToWamid ?? undefined,
        clientId: dto.clientId,
      },
      mediaKey,
    );
    await this.conversations.handOffToStaff(conversation.id, 'wrote', staff.id);
    return this.conversations.toMessageDto(message);
  }

  /** Explicit takeover: silences the bot without sending a message. */
  async takeOver(conversationId: string): Promise<void> {
    this.pending.cancel(conversationId);
    await this.conversations.handOffToStaff(conversationId);
  }

  /** B-60: silences the bot until `until`; a turn waiting to run is dropped. */
  async pause(conversationId: string, staff: AuthUser, dto: PauseBotDto): Promise<void> {
    const until = new Date(dto.until);
    if (until.getTime() <= Date.now()) throw domainError('pause_in_past');
    this.pending.cancel(conversationId);
    await this.conversations.pause(conversationId, until, staff.id);
  }

  async block(conversationId: string, staff: AuthUser): Promise<void> {
    this.pending.cancel(conversationId);
    await this.conversations.block(conversationId, staff.id);
  }

  async unblock(conversationId: string, staff: AuthUser): Promise<void> {
    await this.conversations.unblock(conversationId, staff.id);
  }

  /** Stops the turn that is waiting or running; the timer and the stored phase end together. */
  async cancelBotTurn(conversationId: string): Promise<void> {
    this.pending.cancel(conversationId);
    await this.conversations.setBotTurnPhase(conversationId, null);
  }

  /** Hands the conversation back to the bot, and optionally runs a turn now. */
  async resumeBot(
    conversationId: string,
    staff: AuthUser,
    dto: ResumeBotDto,
  ): Promise<void> {
    const conversation = await this.messenger.load(conversationId);
    const expired =
      conversation.whatsappWindowExpiresAt &&
      conversation.whatsappWindowExpiresAt.getTime() < Date.now();
    if (dto.triggerTurn && expired) {
      throw domainError('whatsapp_window_closed');
    }
    await this.conversations.handBackToBot(conversationId, staff.id);
    if (dto.triggerTurn)
      await this.bus.publish('bot.turn-requested', { conversationId: conversation.id });
  }
}
