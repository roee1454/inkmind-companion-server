import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { stampStaffInstruction } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import { TurnRegistry } from '../../../domain/conversations/turns/registry.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import type {
  ConnectionStatusDto,
  ResumeBotDto,
  SendMessageDto,
} from './actions.dto.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';

/** Staff takeover, messages and bot hand-back for a conversation. */
@Injectable()
export class ConversationActionsService {
  private readonly logger = new Logger(ConversationActionsService.name);

  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly bus: EventBus,
    private readonly conversations: ConversationsService,
    private readonly storage: ObjectStorage,
  ) {}

  connectionStatus(): ConnectionStatusDto {
    return { configured: this.gateway.isConfigured() };
  }

  /** Sends a staff message (text or a file) and takes the conversation over. */
  async sendMessage(
    conversationId: string,
    staff: AuthUser,
    dto: SendMessageDto,
  ) {
    this.cancellation.cancelPending(conversationId);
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
        if (!dto.body.trim())
          throw domainError(400, 'empty_message', 'גוף ההודעה ריק.');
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
      },
      mediaKey,
    );
    await this.conversations.handOffToStaff(conversation.id);
    return this.conversations.toMessageDto(message);
  }

  /** Explicit takeover: silences the bot without sending a message. */
  async takeOver(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    await this.conversations.handOffToStaff(conversationId).catch(() => {
      throw domainError(404, 'conversation_not_found', 'השיחה לא נמצאה.');
    });
  }

  /** Stops the turn that is waiting or running; the timer and the stored phase end together. */
  async cancelBotTurn(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    await this.conversations.setBotTurnPhase(conversationId, null);
  }

  /** Hands the conversation back to the bot, optionally with a staff-only instruction, and optionally runs a turn now. */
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
      throw domainError(
        409,
        'whatsapp_window_closed',
        'חלון 24 השעות של וואטסאפ נסגר — אי אפשר לשלוח מענה יזום של הבוט עד שהלקוח ישלח הודעה חדשה.',
      );
    }
    const instruction = dto.instruction.trim();
    if (instruction) {
      await this.messenger.store(
        conversation.id,
        `internal_staff_${Date.now()}_${randomUUID().slice(0, 8)}`,
        stampStaffInstruction(instruction),
        'text',
        { senderType: 'staff', senderStaffId: staff.id },
      );
    }
    await this.conversations.handBackToBot(conversationId);
    if (dto.triggerTurn)
      await this.bus.publish('bot.turn-requested', {
        conversationId: conversation.id,
        customerId: conversation.customerId,
        force: true,
      });
  }

  /** Starts the bot's conversation with this customer over: NEW, nothing collected, no project attached. */
  async resetBot(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    await conversationLock.runExclusive(conversationId, () =>
      this.machine.transition(conversationId, 'NEW', {
        actor: 'staff',
        reason: 'staff_reset',
        extra: {
          activeProjectId: null,
          tattooInfo: Prisma.DbNull,
          bookingSessionStartedAt: new Date(),
          isStaffCalled: false,
          staffCallReason: null,
          status: 'bot_active',
        },
      }),
    );
  }
}
