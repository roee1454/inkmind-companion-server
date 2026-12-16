import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import type { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import {
  type MediaColumns,
  MessagesService,
  mediaColumns,
} from '../../../domain/conversations/messages/messages.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import type {
  ConnectionStatusDto,
  PauseBotDto,
  ResumeBotDto,
  SendAttachmentDto,
  SendMessageDto,
} from './actions.dto.js';
import {
  ATTACHMENT_MAX_BYTES,
  mediaFacts,
  outgoingKind,
  safeFileName,
} from '../../../platform/storage/media-file.rules.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';

/** The part of a multer upload the send reads. */
export interface UploadedFile {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
}

/** Multer reads the part's file name as Latin-1; a browser sends UTF-8, so a Hebrew name comes back garbled without this. */
function uploadName(original: string | undefined): string | undefined {
  if (!original) return undefined;
  const utf8 = Buffer.from(original, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? original : utf8;
}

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
   * Sends a staff text and takes the conversation over. With the app's `clientId`, a send that was already made (or is
   * on its way) answers with that message instead of sending again (BC-068): a retry after a lost answer cannot reach
   * the customer twice.
   */
  sendMessage(conversationId: string, staff: AuthUser, dto: SendMessageDto): Promise<MessageDto> {
    return this.once(dto.clientId, () => this.sendText(conversationId, staff, dto));
  }

  /** Sends a file staff picked (BC-069), with the same once-only rule as a text. */
  sendAttachment(
    conversationId: string,
    staff: AuthUser,
    file: UploadedFile | undefined,
    dto: SendAttachmentDto,
  ): Promise<MessageDto> {
    return this.once(dto.clientId, () => this.attach(conversationId, staff, file, dto));
  }

  /** One API instance, so the in-flight map is enough for the race between a send and its retry. */
  private async once(clientId: string | undefined, send: () => Promise<MessageDto>): Promise<MessageDto> {
    if (!clientId) return send();
    const running = this.inFlight.get(clientId);
    if (running) return running;
    const sent = (async () => {
      const existing = await this.messages.findByClientId(clientId);
      if (existing) return this.conversations.toMessageDto(existing);
      return send();
    })();
    this.inFlight.set(clientId, sent);
    try {
      return await sent;
    } finally {
      this.inFlight.delete(clientId);
    }
  }

  private async sendText(conversationId: string, staff: AuthUser, dto: SendMessageDto): Promise<MessageDto> {
    if (!dto.body.trim()) throw domainError('empty_message');
    this.pending.cancel(conversationId);
    const conversation = await this.messenger.load(conversationId);
    let wamid: string;
    try {
      ({ wamid } = await this.gateway.client().sendText({
        to: this.messenger.phoneOf(conversation),
        body: dto.body,
        replyToWamid: dto.replyToWamid ?? undefined,
      }));
    } catch (error) {
      throw this.sendFailure(error);
    }
    return this.finish(conversation.id, staff, wamid, dto.body, 'text', dto);
  }

  /**
   * The file is kept in our storage first, so a message the customer received always has its copy; when WhatsApp
   * refuses it the copy is removed again. The type comes from the file's bytes, never from the app's word.
   */
  private async attach(
    conversationId: string,
    staff: AuthUser,
    file: UploadedFile | undefined,
    dto: SendAttachmentDto,
  ): Promise<MessageDto> {
    if (!file?.buffer?.length) throw domainError('file_required');
    if (file.buffer.length > ATTACHMENT_MAX_BYTES) throw domainError('attachment_too_large');
    const detected = await fileTypeFromBuffer(file.buffer);
    const mime = (detected?.mime ?? file.mimetype ?? 'application/octet-stream').toLowerCase();
    const name = safeFileName(dto.filename ?? uploadName(file.originalname), detected ? `file.${detected.ext}` : 'file');
    const kind = outgoingKind(mime, file.buffer.length);

    this.pending.cancel(conversationId);
    const conversation = await this.messenger.load(conversationId);
    const key = `messages/staff/${randomUUID()}/${name}`;
    await this.storage.put(key, file.buffer, mime);
    let wamid: string;
    try {
      const client = this.gateway.client();
      const { mediaId } = await client.uploadMedia(new Blob([new Uint8Array(file.buffer)], { type: mime }), mime);
      ({ wamid } = await client.sendMedia({
        to: this.messenger.phoneOf(conversation),
        type: kind,
        mediaId,
        caption: dto.caption || undefined,
        filename: name,
        replyToWamid: dto.replyToWamid,
      }));
    } catch (error) {
      await this.storage.delete(key).catch(() => undefined);
      throw this.sendFailure(error);
    }
    const media = mediaColumns(key, mediaFacts(file.buffer, mime, name));
    return this.finish(conversation.id, staff, wamid, dto.caption, kind, dto, media);
  }

  private sendFailure(error: unknown): unknown {
    if (error instanceof WhatsAppApiError || (error instanceof Error && !('getStatus' in error)))
      return this.messenger.failure(
        error,
        'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הודעה חופשית.',
        'שליחת ההודעה נכשלה',
      );
    return error;
  }

  private async finish(
    conversationId: string,
    staff: AuthUser,
    wamid: string,
    body: string,
    type: MessageType,
    dto: { replyToWamid?: string | null; clientId?: string },
    media?: MediaColumns,
  ): Promise<MessageDto> {
    const message = await this.messenger.store(
      conversationId,
      wamid,
      body,
      type,
      {
        senderType: 'staff',
        senderStaffId: staff.id,
        replyToWamid: dto.replyToWamid ?? undefined,
        clientId: dto.clientId,
      },
      media,
    );
    await this.conversations.handOffToStaff(conversationId, 'wrote', staff.id);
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
