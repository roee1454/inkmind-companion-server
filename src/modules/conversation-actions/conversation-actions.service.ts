import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { domainError } from '../../common/errors/domain-error.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { stampStaffInstruction } from '../../common/ai/staff-instruction.js';
import { BotTurnService } from '../bot/bot-turn.service.js';
import { TurnCancellation } from '../bot/turn-cancellation.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';
import { MessagesService } from '../conversations/messages.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';
import type {
  ConnectionStatusDto,
  ResumeBotDto,
  SendMessageDto,
} from './conversation-actions.dto.js';

/** Staff takeover, messages and bot hand-back for a conversation. */
@Injectable()
export class ConversationActionsService {
  private readonly logger = new Logger(ConversationActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messaging: CustomerMessaging,
    private readonly messages: MessagesService,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnCancellation,
    private readonly bot: BotTurnService,
    private readonly conversations: ConversationsService,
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
    const replyToWamid = dto.replyToWamid ?? undefined;
    if (!dto.mediaData && !dto.body.trim())
      throw domainError(400, 'empty_message', 'גוף ההודעה ריק.');
    const message = await this.messaging.send(
      { conversationId },
      dto.mediaData
        ? {
            type: 'media',
            bytes: Buffer.from(dto.mediaData.base64, 'base64'),
            mimeType: dto.mediaData.mimeType,
            filename: dto.mediaData.filename,
            caption: dto.body || undefined,
            replyToWamid,
          }
        : { type: 'text', body: dto.body, replyToWamid },
      { senderType: 'staff', senderStaffId: staff.id },
    );
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { status: 'staff_handling' },
    });
    return this.conversations.toMessageDto(message);
  }

  /** Explicit takeover (HITL-6): silences the bot without sending a message. */
  async takeOver(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    await this.prisma.conversation
      .update({
        where: { id: conversationId },
        data: { status: 'staff_handling' },
      })
      .catch(() => {
        throw domainError(404, 'conversation_not_found', 'השיחה לא נמצאה.');
      });
  }

  cancelBotTurn(conversationId: string): void {
    this.cancellation.cancelPending(conversationId);
  }

  /** Hands the conversation back to the bot, optionally with a staff-only instruction, and optionally runs a turn now. */
  async resumeBot(
    conversationId: string,
    staff: AuthUser,
    dto: ResumeBotDto,
  ): Promise<void> {
    const conversation = await this.conversations.withCustomer(conversationId);
    if (dto.triggerTurn) this.messaging.assertWindowOpen(conversation);
    const instruction = dto.instruction.trim();
    if (instruction) {
      await this.messages.record({
        conversationId: conversation.id,
        whatsappMessageId: `internal_staff_${Date.now()}_${randomUUID().slice(0, 8)}`,
        direction: 'outbound',
        senderType: 'staff',
        senderStaffId: staff.id,
        type: 'text',
        body: stampStaffInstruction(instruction),
        status: 'sent',
        seen: true,
        timestamp: new Date(),
      });
    }
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      },
    });
    if (dto.triggerTurn) {
      void this.bot
        .runLocked(conversation.id, conversation.customerId, { force: true })
        .catch((error) =>
          this.logger.error('bot turn on resume failed', error),
        );
    }
  }

  /** Starts the bot's conversation with this customer over: NEW, nothing collected, no project attached. */
  async resetBot(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const { conversationLock } =
      await import('../../common/concurrency/keyed-lock.js');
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
