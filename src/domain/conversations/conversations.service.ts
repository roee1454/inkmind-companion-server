import { isUniqueViolation } from '../../platform/prisma/prisma-errors.js';
import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Conversation, Message } from '../../generated/prisma/client.js';
import { staffCallDetailsOf } from './staff-attention/staff-attention.rules.js';
import { recordTransition } from '../../platform/history/history.js';
import { ConversationControlService } from './control/control.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { EventsService } from '../../platform/events/events.service.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import { nameOfKey } from '../../platform/storage/media-file.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { MessagesService, type QuotedMessage } from './messages/messages.service.js';
import { ParkedQuestionsService } from './parked-questions/parked-questions.service.js';
import { PastChatsService } from './past-chats/past-chats.service.js';
import type {
  ConversationDto,
  MessageDto,
  MessagesPageDto,
  MessagesQueryDto,
  SeenResultDto,
} from './conversations.dto.js';

const notFound = () => domainError('conversation_not_found');

/** The inbox and the thread. */
@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly notifications: NotificationsService,
    private readonly events: EventsService,
    private readonly control: ConversationControlService,
    private readonly bus: EventBus,
    private readonly parked: ParkedQuestionsService,
    private readonly messageLog: MessagesService,
    private readonly pastChats: PastChatsService,
  ) {}

  /** Deletes the conversation with its messages (the database cascades them), inside the caller's transaction. */
  async remove(tx: Tx, conversationId: string): Promise<void> {
    await tx.conversation.delete({ where: { id: conversationId } });
  }

  /** A conversation for a customer who has none yet, opened by staff or a lifecycle message, with the transition that explains why. */
  async startForCustomer(input: {
    customerId: string;
    reason: string;
    now: Date;
    /** Who answers: unset leaves the database default (the bot). */
    status?: Conversation['status'];
    /** Who opened it; the lifecycle (the system) unless staff did. */
    actor?: 'system' | 'staff';
  }): Promise<Conversation> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.conversation.create({
        data: {
          customerId: input.customerId,
          lastMessageAt: input.now,
          ...(input.status ? { status: input.status, control: input.status === 'bot_active' ? 'bot' : 'staff' } : {}),
        },
        include: { customer: { select: { phone: true } } },
      });
      // BC-202: writing to someone from the past chats goes on from that chat.
      await this.pastChats.join(created.id, created.customer.phone, tx);
      await recordTransition(tx, {
        entity: 'conversations',
        entityId: created.id,
        from: null,
        to: created.control,
        actor: input.actor ?? 'system',
        reason: input.reason,
      });
      return created;
    });
  }

  /** The customer's conversation, opened when this is their first message: staff answer it when the bot is off. */
  async findOrCreateForCustomer(input: {
    customerId: string;
    now: Date;
    windowExpiresAt: Date;
    botOn: boolean;
  }): Promise<Conversation> {
    const existing = await this.findByCustomer(input.customerId);
    if (existing) return existing;
    try {
      return await this.prisma.conversation.create({
        data: {
          customerId: input.customerId,
          status: input.botOn ? 'bot_active' : 'staff_handling',
          control: input.botOn ? 'bot' : 'staff',
          lastMessageAt: input.now,
          whatsappWindowExpiresAt: input.windowExpiresAt,
        },
      });
    } catch (error) {
      // Two first messages of one new customer raced: the other one created it.
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.conversation.findUniqueOrThrow({
        where: { customerId: input.customerId },
      });
    }
  }

  /** The customer wrote: the 24-hour reply window of WhatsApp restarts. */
  async setWhatsappWindow(
    conversationId: string,
    expiresAt: Date,
  ): Promise<void> {
    // Only moves forward: a late-delivered older message cannot shorten the window a newer one opened (BC-078).
    await this.prisma.conversation.updateMany({
      where: {
        id: conversationId,
        OR: [{ whatsappWindowExpiresAt: null }, { whatsappWindowExpiresAt: { lt: expiresAt } }],
      },
      data: { whatsappWindowExpiresAt: expiresAt },
    });
  }

  /** Staff gave the conversation back to the bot: the staff call is over. Also ends a pause early. */
  async handBackToBot(conversationId: string, staffId?: string): Promise<void> {
    await this.refuseBlocked(conversationId);
    await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          status: 'bot_active',
          isStaffCalled: false,
          staffCallReason: null,
        },
      });
      // The new engine's control follows the old status (06-control): given back, the bot may answer again.
      await this.control.move(tx, conversationId, 'returned_to_bot', 'staff', undefined, staffId);
    });
  }

  /** A template opened a conversation that already existed: who answers, and when it last moved. */
  setStatusAndTouch(
    conversationId: string,
    status: Conversation['status'],
    now: Date,
  ): Promise<Conversation> {
    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: { status, lastMessageAt: now },
    });
  }

  /** Staff answer from here, so no bot turn is waiting: the phase goes with it. */
  /** Staff answer from now on: they wrote to the customer (C1) or took the conversation. */
  async handOffToStaff(conversationId: string, by: 'wrote' | 'took' = 'took', staffId?: string): Promise<void> {
    const event = by === 'wrote' ? 'staff_wrote' : 'staff_took';
    if (by === 'took') await this.refuseBlocked(conversationId);
    const moved = await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({
        where: { id: conversationId },
        data: { status: 'staff_handling', botTurnPhase: null },
      });
      return this.control.move(tx, conversationId, event, 'staff', undefined, staffId);
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
    // The engine sets its timers from it (C3: staff are reminded while they keep the conversation).
    if (moved.ok && moved.to !== moved.from) await this.bus.publish('conversation.control-moved', { conversationId, event, from: moved.from, to: moved.to });
  }

  /**
   * B-60: the bot and its timer messages stay silent until `until`, then the bot answers what the customer left
   * unanswered. Staff can still write; "take over" or "back to the bot" ends the pause early.
   */
  async pause(conversationId: string, until: Date, staffId: string): Promise<void> {
    await this.refuseBlocked(conversationId);
    await this.moveControl(conversationId, 'paused', staffId, until);
  }

  /** B-60: the customer's messages are kept, never answered, and staff are not notified, until unblocked. */
  async block(conversationId: string, staffId: string): Promise<void> {
    await this.moveControl(conversationId, 'blocked', staffId);
  }

  async unblock(conversationId: string, staffId: string): Promise<void> {
    await this.moveControl(conversationId, 'unblocked', staffId);
  }

  private async moveControl(conversationId: string, event: 'paused' | 'blocked' | 'unblocked', staffId: string, until?: Date): Promise<void> {
    const moved = await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({ where: { id: conversationId }, data: { botTurnPhase: null } });
      return this.control.move(tx, conversationId, event, 'staff', until, staffId);
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
    // The engine sets the pause's end timer from it.
    if (moved.ok) await this.bus.publish('conversation.control-moved', { conversationId, event, from: moved.from, to: moved.to });
  }

  private async refuseBlocked(conversationId: string): Promise<void> {
    const c = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { control: true } });
    if (!c) throw domainError('conversation_not_found');
    if (c.control === 'blocked') throw domainError('conversation_blocked');
  }

  async reactivateBot(conversationId: string): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { status: 'bot_active' },
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
  }

  /** What the app shows while the bot's turn waits for more messages (`cooldown`) or runs (`typing`); null once it is over. */
  async setBotTurnPhase(
    conversationId: string,
    botTurnPhase: 'cooldown' | 'typing' | null,
  ): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { botTurnPhase },
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
  }

  /**
   * The bot called staff, or a turn failed: a person answers from here, and `reason` says why.
   * `appointmentId` is the appointment the call is about, so the staff action that answers it acts on that one.
   */
  async escalate(
    conversationId: string,
    reason: string,
    activeProjectId?: string,
    details?: string,
    appointmentId?: string,
  ): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: reason,
        staffCallContext: details ? { reason, details } : Prisma.DbNull,
        // BC-197: it needs a person now, so it is back in the inbox.
        archivedAt: null,
        ...(activeProjectId ? { activeProjectId } : {}),
        ...(appointmentId ? { currentAppointmentId: appointmentId } : {}),
      },
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
  }

  find(conversationId: string): Promise<Conversation | null> {
    return this.prisma.conversation.findUnique({
      where: { id: conversationId },
    });
  }

  findByCustomer(customerId: string): Promise<Conversation | null> {
    return this.prisma.conversation.findUnique({ where: { customerId } });
  }

  /** Stamps the conversation as just messaged. */
  async touchLastMessage(conversationId: string): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: new Date() },
    });
  }

  /** The project the bot is booking for. */
  async setActiveProject(
    conversationId: string,
    projectId: string,
  ): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { activeProjectId: projectId },
    });
  }

  /** The inbox, newest message first; conversations that never had a message come last. */
  list(): Promise<ConversationDto[]> {
    return this.summaries();
  }

  /** Inbox rows of the given conversations (all of them when `ids` is omitted), as `list` gives them. */
  async summaries(ids?: string[]): Promise<ConversationDto[]> {
    const only = ids ? { id: { in: ids } } : {};
    const [rows, unseen] = await Promise.all([
      this.prisma.conversation.findMany({
        where: only,
        orderBy: [
          { lastMessageAt: { sort: 'desc', nulls: 'last' } },
          { id: 'desc' },
        ],
        include: {
          customer: {
            select: { name: true, phone: true, source: true, blacklistedAt: true },
          },
          preferences: { orderBy: { staffId: 'asc' } },
          pastChat: { select: { id: true } },
        },
      }),
      this.prisma.message.groupBy({
        by: ['conversationId'],
        where: {
          seen: false,
          direction: 'inbound',
          ...(ids ? { conversationId: { in: ids } } : {}),
        },
        _count: { _all: true },
      }),
    ]);
    const unreadBy = new Map(
      unseen.map((u) => [u.conversationId, u._count._all]),
    );
    // B-88: a supervised draft waiting for staff puts the conversation among the ones that need someone.
    const drafts = new Set(
      (
        await this.prisma.botTurn.findMany({
          where: {
            outcome: null,
            replyText: { not: null },
            ...(ids ? { conversationId: { in: ids } } : {}),
          },
          distinct: ['conversationId'],
          select: { conversationId: true },
        })
      ).map((d) => d.conversationId),
    );
    const parked = await this.parked.openCounts(ids);
    return rows.map((c) => ({
      id: c.id,
      customerId: c.customerId,
      customerName: c.customer.name ?? '',
      customerPhone: c.customer.phone,
      customerSource: c.customer.source,
      customerBlacklisted: c.customer.blacklistedAt !== null,
      status: c.status,
      staffCallReason: c.staffCallReason,
      staffCallDetails: staffCallDetailsOf(c),
      lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
      lastMessagePreview: c.lastMessagePreview ?? '',
      lastMessageSender: c.lastMessageSender,
      windowExpiresAt: c.whatsappWindowExpiresAt?.toISOString() ?? null,
      unreadCount: unreadBy.get(c.id) ?? 0,
      botTurnPhase: c.botTurnPhase,
      control: c.control,
      pausedUntil: c.pausedUntil?.toISOString() ?? null,
      botLevelOverride: c.botLevelOverride,
      language: c.language,
      draftWaiting: drafts.has(c.id),
      openParkedQuestions: parked.get(c.id) ?? 0,
      archivedAt: c.archivedAt?.toISOString() ?? null,
      markedUnread: c.markedUnread,
      pinnedBy: c.preferences.filter((p) => p.pinnedAt).map((p) => p.staffId),
      mutedBy: c.preferences.filter((p) => p.mutedAt).map((p) => p.staffId),
      pastChatId: c.pastChat?.id ?? null,
    }));
  }

  /** The newest `limit` messages, oldest first; `before` pages further back. */
  async messages(
    conversationId: string,
    query: MessagesQueryDto,
  ): Promise<MessagesPageDto> {
    if (
      !(await this.prisma.conversation.count({ where: { id: conversationId } }))
    )
      throw notFound();
    let older = {};
    if (query.before) {
      const anchor = await this.prisma.message.findFirst({
        where: { id: query.before, conversationId },
        select: { id: true, timestamp: true },
      });
      if (!anchor)
        throw domainError(
          'invalid_cursor',
          'ההודעה שממנה נטען המשך אינה קיימת בשיחה.',
        );
      older = {
        OR: [
          { timestamp: { lt: anchor.timestamp } },
          { timestamp: anchor.timestamp, id: { lt: anchor.id } },
        ],
      };
    }
    const rows = await this.prisma.message.findMany({
      // A reaction shows on the message it points at; its rows from before BC-198 are not listed.
      where: { conversationId, type: { not: 'reaction' }, ...older },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: { senderStaff: { select: { name: true } }, answered: { select: { id: true } } },
    });
    const page = rows.slice(0, query.limit).reverse();
    const quotes = await this.messageLog.quoted(page.flatMap((m) => m.replyToWamid ?? []));
    return {
      messages: await Promise.all(page.map((m) => this.toMessageDto(m, quotes))),
      hasMore: rows.length > query.limit,
    };
  }

  /** Marks the customer's messages seen, takes the "unread" mark off and reads the conversation's message notifications. */
  async markSeen(conversationId: string): Promise<SeenResultDto> {
    if (
      !(await this.prisma.conversation.count({ where: { id: conversationId } }))
    )
      throw notFound();
    const { count } = await this.prisma.message.updateMany({
      where: { conversationId, seen: false, direction: 'inbound' },
      data: { seen: true },
    });
    const unmarked = await this.prisma.conversation.updateMany({
      where: { id: conversationId, markedUnread: true },
      data: { markedUnread: false },
    });
    const readNotifications =
      await this.notifications.markConversationMessagesRead(conversationId);
    if (count + unmarked.count > 0)
      this.events.emit({ type: 'conversation.updated', conversationId });
    return { readNotifications };
  }

  unseenCount(): Promise<number> {
    return this.prisma.message.count({
      where: { seen: false, direction: 'inbound' },
    });
  }

  /** `quotes` holds the messages a page answers, read together; without it the quote is read here. */
  async toMessageDto(
    m: Message & { senderStaff?: { name: string } | null; answered?: { id: string } | null },
    quotes?: Map<string, QuotedMessage>,
  ): Promise<MessageDto> {
    const quoted = m.replyToWamid ? (quotes ?? (await this.messageLog.quoted([m.replyToWamid]))).get(m.replyToWamid) : undefined;
    // Only a staff message can answer a parked question (BC-087).
    const answered =
      m.answered !== undefined
        ? (m.answered?.id ?? null)
        : m.senderType === 'staff'
          ? ((await this.prisma.parkedQuestion.findUnique({ where: { answerMessageId: m.id }, select: { id: true } }))?.id ?? null)
          : null;
    const staffName =
      m.senderStaff !== undefined
        ? (m.senderStaff?.name ?? null)
        : m.senderStaffId
          ? ((
              await this.prisma.staff.findUnique({
                where: { id: m.senderStaffId },
                select: { name: true },
              })
            )?.name ?? null)
          : null;
    return {
      id: m.id,
      direction: m.direction,
      senderType: m.senderType,
      senderStaffId: m.senderStaffId,
      senderStaffName: staffName,
      type: m.type,
      body: m.body ?? '',
      mediaUrl:
        (m.playbackKey ?? m.mediaKey)
          ? await this.storage.signedUrl(m.playbackKey ?? m.mediaKey!)
          : null,
      mediaDownloadUrl: m.mediaKey
        ? await this.storage.signedUrl(m.mediaKey, undefined, m.mediaName ?? nameOfKey(m.mediaKey))
        : null,
      mediaMime: m.mediaMime,
      mediaName: m.mediaName,
      mediaBytes: m.mediaBytes,
      mediaWidth: m.mediaWidth,
      mediaHeight: m.mediaHeight,
      audio:
        m.type === 'audio' && m.audioDurationMs !== null
          ? { durationMs: m.audioDurationMs, waveform: m.audioWaveform }
          : null,
      status: m.status,
      timestamp: m.timestamp.toISOString(),
      replyToWamid: m.replyToWamid,
      quoted: quoted
        ? { id: quoted.id, senderType: quoted.senderType, senderStaffName: quoted.senderStaff?.name ?? null, type: quoted.type, body: quoted.body ?? '' }
        : null,
      customerReaction: m.customerReaction,
      studioReaction: m.studioReaction,
      errorDetail: m.errorDetail,
      seen: m.seen,
      mediaCategory: m.mediaCategory,
      whatsappMessageId: m.whatsappMessageId,
      appointmentId: m.appointmentId,
      clientId: m.clientId,
      answersParkedQuestion: answered,
    };
  }
}
