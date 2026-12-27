import { domainError } from '../../../platform/common/errors/domain-error.js';
import { advancesStatus } from './status.rules.js';
import { Injectable } from '@nestjs/common';
import type { Message, Prisma } from '../../../generated/prisma/client.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { previewOf } from '../conversation-preview.rules.js';
import type { MediaFacts } from '../../../platform/storage/media-file.rules.js';

/** Where a stored media file is served (a stable, authenticated link; the file itself sits in private storage). */
export const messageMediaPath = (messageId: string) =>
  `/v1/messages/${messageId}/media`;

/** A stored file and what the app shows about it before downloading it (BC-069), as the message columns hold them. */
export function mediaColumns(key: string, facts: MediaFacts) {
  return {
    mediaKey: key,
    mediaMime: facts.mime,
    mediaName: facts.name,
    mediaBytes: facts.bytes,
    mediaWidth: facts.width,
    mediaHeight: facts.height,
  };
}
export type MediaColumns = ReturnType<typeof mediaColumns>;

/** What a reply shows of the message it answers. */
export type QuotedMessage = Pick<Message, 'id' | 'senderType' | 'type' | 'body'> & { senderStaff: { name: string } | null };

export type RecordMessageInput = Pick<
  Prisma.MessageUncheckedCreateInput,
  | 'conversationId'
  | 'whatsappMessageId'
  | 'direction'
  | 'senderType'
  | 'type'
  | 'timestamp'
> &
  Partial<
    Pick<
      Prisma.MessageUncheckedCreateInput,
      | 'senderStaffId'
      | 'body'
      | 'mediaKey'
      | 'mediaMime'
      | 'mediaName'
      | 'mediaBytes'
      | 'mediaWidth'
      | 'mediaHeight'
      | 'status'
      | 'replyToWamid'
      | 'platformKind'
      | 'forwarded'
      | 'errorDetail'
      | 'mediaCategory'
      | 'appointmentId'
      | 'seen'
      | 'clientId'
      | 'playbackKey'
      | 'audioDurationMs'
      | 'audioWaveform'
    >
  >;

/**
 * The single writer of messages. Every sender (webhook, bot, staff, templates) goes through
 * `record`, so none has to remember to refresh the inbox line. This replaces the PocketBase hook
 * `conversation-preview`, and also keeps `lastMessageAt` current, which each old writer set by hand.
 */
@Injectable()
export class MessagesService {
  /** The storage key of a message's file, or null when it has none. */
  async mediaKeyOf(id: string): Promise<string | null> {
    const message = await this.prisma.message.findUnique({
      where: { id },
      select: { mediaKey: true },
    });
    return message?.mediaKey ?? null;
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  /** What a voice note says, once transcribed. Only the bot reads it (BC-070); the app is not told, it shows the player. */
  async setTranscript(id: string, transcript: string): Promise<void> {
    await this.prisma.message.update({ where: { id }, data: { transcript } });
  }

  /** A voice note's playable copy, length and waveform, made after it was stored; the app swaps in the player. */
  async setVoiceNote(
    id: string,
    voice: { playbackKey: string; audioDurationMs: number; audioWaveform: number[] },
  ): Promise<void> {
    const message = await this.prisma.message.update({ where: { id }, data: voice });
    this.events.emit({
      type: 'message.updated',
      conversationId: message.conversationId,
      messageId: id,
    });
  }

  /** A customer's file that arrived late (BC-071): it is kept now, and the download error is gone. */
  async setMedia(id: string, media: MediaColumns) {
    const message = await this.prisma.message.update({
      where: { id },
      data: { ...media, errorDetail: null },
    });
    this.events.emit({
      type: 'message.updated',
      conversationId: message.conversationId,
      messageId: id,
    });
    return message;
  }

  /** The engine knows what a file is (a payment proof, an inspiration picture) once it has read the turn. */
  async categorize(tx: Prisma.TransactionClient, ids: string[], category: 'inspiration' | 'verification'): Promise<void> {
    if (ids.length) await tx.message.updateMany({ where: { id: { in: ids } }, data: { mediaCategory: category } });
  }

  /** Staff tagged a file as an inspiration image or a payment receipt. 404 when the message is gone. */
  async setMediaCategory(
    messageId: string,
    category: 'inspiration' | 'verification' | null,
  ) {
    return this.prisma.message
      .update({
        where: { id: messageId },
        data: { mediaCategory: category },
        include: { conversation: true },
      })
      .catch(() => {
        throw domainError('message_not_found');
      });
  }

  /**
   * A delivery status from Meta for a message we sent; one that arrives out of order keeps the more advanced status.
   * Returns the message when its status moved (so a repeated `failed` is acted on once), else null.
   */
  async recordDeliveryStatus(
    whatsappMessageId: string,
    update: {
      status: 'sent' | 'delivered' | 'read' | 'failed';
      errorDetail?: string;
    },
  ): Promise<Message | null> {
    const message = await this.prisma.message.findUnique({
      where: { whatsappMessageId },
    });
    // A message we never stored (sent before this system existed) has nothing to update.
    if (!message || !advancesStatus(message.status, update.status)) return null;
    const updated = await this.prisma.message.update({
      where: { id: message.id },
      data: {
        status: update.status,
        ...(update.errorDetail ? { errorDetail: update.errorDetail } : {}),
      },
    });
    this.events.emit({
      type: 'message.updated',
      conversationId: message.conversationId,
      messageId: message.id,
    });
    return message.status === update.status ? null : updated;
  }

  /**
   * What a side reacted to a message with (BC-198): the last emoji counts, and null takes it back. It is no message of its
   * own, so it moves nothing in the inbox and answers nothing. Null when we never stored the message it points at.
   */
  async setReaction(whatsappMessageId: string, by: 'customer' | 'studio', emoji: string | null): Promise<Message | null> {
    const found = await this.prisma.message.findUnique({ where: { whatsappMessageId }, select: { id: true } });
    if (!found) return null;
    const message = await this.prisma.message.update({
      where: { id: found.id },
      data: by === 'customer' ? { customerReaction: emoji } : { studioReaction: emoji },
    });
    this.events.emit({ type: 'message.updated', conversationId: message.conversationId, messageId: message.id });
    return message;
  }

  /** The messages these WhatsApp ids name, for the quote a reply shows above it (BC-198). */
  async quoted(whatsappMessageIds: string[]): Promise<Map<string, QuotedMessage>> {
    const wanted = [...new Set(whatsappMessageIds)];
    if (!wanted.length) return new Map();
    const rows = await this.prisma.message.findMany({
      where: { whatsappMessageId: { in: wanted } },
      select: { id: true, whatsappMessageId: true, senderType: true, type: true, body: true, senderStaff: { select: { name: true } } },
    });
    return new Map(rows.map((r) => [r.whatsappMessageId, r]));
  }

  /** Files the inspiration images a customer sent under the appointment they were sent for; ones already filed stay. */
  async attachToAppointment(
    messageIds: string[],
    appointmentId: string,
  ): Promise<void> {
    await this.prisma.message.updateMany({
      where: { id: { in: messageIds }, appointmentId: null },
      data: { appointmentId },
    });
  }

  find(id: string): Promise<Message | null> {
    return this.prisma.message.findUnique({ where: { id } });
  }

  /** The staff send the app gave this id, if it was stored already (BC-068). */
  findByClientId(clientId: string): Promise<Message | null> {
    return this.prisma.message.findUnique({ where: { clientId } });
  }

  /**
   * Stores a message and updates its conversation in one transaction. A message with a WhatsApp id that
   * already exists (the webhook delivers retries) is not stored twice: `created` is false and the
   * conversation is left alone.
   */
  async record(
    input: RecordMessageInput,
  ): Promise<{ message: Message; created: boolean }> {
    try {
      const message = await this.prisma.$transaction(async (tx) => {
        const created = await tx.message.create({ data: input });
        const preview = previewOf({
          whatsappMessageId: created.whatsappMessageId,
          type: created.type,
          body: created.body,
        });
        if (preview !== null) {
          await tx.conversation.update({
            where: { id: created.conversationId },
            data: {
              lastMessagePreview: preview,
              lastMessageSender: created.senderType,
            },
          });
        }
        // Only moves forward, so a late-arriving older message cannot send the conversation back down the inbox.
        await tx.conversation.updateMany({
          where: {
            id: created.conversationId,
            OR: [
              { lastMessageAt: null },
              { lastMessageAt: { lt: created.timestamp } },
            ],
          },
          data: { lastMessageAt: created.timestamp },
        });
        // BC-197: the customer or staff wrote, so it is no longer put away. A blocked customer stays where they were put.
        if (created.senderType !== 'ai_bot')
          await tx.conversation.updateMany({
            where: { id: created.conversationId, archivedAt: { not: null }, control: { not: 'blocked' } },
            data: { archivedAt: null },
          });
        return created;
      });
      this.events.emit({
        type: 'message.created',
        conversationId: message.conversationId,
        messageId: message.id,
      });
      this.events.emit({
        type: 'conversation.updated',
        conversationId: message.conversationId,
      });
      return { message, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.prisma.message.findUniqueOrThrow({
        where: { whatsappMessageId: input.whatsappMessageId },
      });
      return { message: existing, created: false };
    }
  }
}
