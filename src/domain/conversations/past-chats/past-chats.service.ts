import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { PastChat, Prisma } from '../../../generated/prisma/client.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { decodeCursor, encodeCursor } from '../../../platform/common/pagination/cursor.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type {
  importedChatSchema,
  ImportPastChatsDto,
  ImportPastChatsResultDto,
  PastChatDto,
  PastChatsPageDto,
  PastChatsQueryDto,
  PastMessagesPageDto,
  PastMessagesQueryDto,
} from './past-chats.dto.js';

type ImportedChat = z.output<typeof importedChatSchema>;

/** As much of the last message as a row of the archive shows. */
const PREVIEW_LENGTH = 200;

/**
 * The studio's WhatsApp chats from before it worked here (BC-202). The one writer of `past_chats` and `past_messages`.
 * A past chat is only history until the person writes or staff write to them; then it is joined to their conversation.
 */
@Injectable()
export class PastChatsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Brings chats in. Sending the same ones again adds only what is new, so an import that was cut can be run again. */
  async import(dto: ImportPastChatsDto): Promise<ImportPastChatsResultDto> {
    let addedMessages = 0;
    let joined = 0;
    for (const chat of dto.chats) {
      const saved = await this.prisma.$transaction((tx) => this.importChat(tx, chat));
      addedMessages += saved.added;
      if (saved.joined) joined += 1;
    }
    return { chats: dto.chats.length, addedMessages, joined };
  }

  private async importChat(tx: Tx, chat: ImportedChat): Promise<{ added: number; joined: boolean }> {
    const last = chat.messages.reduce((a, b) => (Date.parse(b.sentAt) >= Date.parse(a.sentAt) ? b : a));
    const row = await tx.pastChat.upsert({
      where: { phone: chat.phone },
      create: { phone: chat.phone, name: chat.name, profileName: chat.profileName, ...lastMessageOf({ ...last, sentAt: new Date(last.sentAt) }) },
      // A file that does not know a name leaves the one that is here.
      update: { name: chat.name ?? undefined, profileName: chat.profileName ?? undefined },
    });
    const { count } = await tx.pastMessage.createMany({
      data: chat.messages.map(({ key, sentAt, ...m }) => ({ ...m, pastChatId: row.id, sourceKey: key, sentAt: new Date(sentAt) })),
      skipDuplicates: true,
    });
    // Counted from what is stored: this call may be a part of the chat, or bring what is here already.
    const [newest, messageCount] = await Promise.all([
      tx.pastMessage.findFirstOrThrow({ where: { pastChatId: row.id }, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }] }),
      tx.pastMessage.count({ where: { pastChatId: row.id } }),
    ]);
    await tx.pastChat.update({ where: { id: row.id }, data: { messageCount, ...lastMessageOf(newest) } });
    if (row.conversationId) return { added: count, joined: true };
    const conversation = await tx.conversation.findFirst({ where: { customer: { phone: chat.phone } }, select: { id: true } });
    return { added: count, joined: conversation ? await this.join(conversation.id, chat.phone, tx) : false };
  }

  /** The archive: chats that did not become a conversation yet, the newest first. */
  async list(query: PastChatsQueryDto): Promise<PastChatsPageDto> {
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !after) throw domainError('invalid_cursor');
    const where: Prisma.PastChatWhereInput = { conversationId: null, ...matching(query.q) };
    const [rows, total] = await Promise.all([
      this.prisma.pastChat.findMany({
        where: after ? { AND: [where, { OR: [{ lastMessageAt: { lt: after.updatedAt } }, { lastMessageAt: after.updatedAt, id: { lt: after.id } }] }] } : where,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      }),
      this.prisma.pastChat.count({ where }),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return { items: page.map(toDto), total, nextCursor: rows.length > query.limit && last ? encodeCursor(last.lastMessageAt, last.id) : null };
  }

  async get(id: string): Promise<PastChatDto> {
    const row = await this.prisma.pastChat.findUnique({ where: { id } });
    if (!row) throw domainError('past_chat_not_found');
    return toDto(row);
  }

  /** The newest `limit` messages, oldest first; `before` pages further back. */
  async messages(id: string, query: PastMessagesQueryDto): Promise<PastMessagesPageDto> {
    if (!(await this.prisma.pastChat.count({ where: { id } }))) throw domainError('past_chat_not_found');
    let older: Prisma.PastMessageWhereInput = {};
    if (query.before) {
      const anchor = await this.prisma.pastMessage.findFirst({ where: { id: query.before, pastChatId: id } });
      if (!anchor) throw domainError('invalid_cursor', 'ההודעה שממנה נטען המשך אינה קיימת בשיחה.');
      older = { OR: [{ sentAt: { lt: anchor.sentAt } }, { sentAt: anchor.sentAt, id: { lt: anchor.id } }] };
    }
    const rows = await this.prisma.pastMessage.findMany({
      where: { pastChatId: id, ...older },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    return {
      messages: rows
        .slice(0, query.limit)
        .reverse()
        .map((m) => ({ id: m.id, fromStudio: m.fromStudio, kind: m.kind, body: m.body ?? '', sentAt: m.sentAt.toISOString() })),
      hasMore: rows.length > query.limit,
    };
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.pastChat.deleteMany({ where: { id } });
    if (!count) throw domainError('past_chat_not_found');
  }

  /** Takes back a whole import. What became a conversation is part of it by now and stays. */
  async removeAll(): Promise<void> {
    await this.prisma.pastChat.deleteMany({ where: { conversationId: null } });
  }

  async exist(): Promise<boolean> {
    return (await this.prisma.pastChat.findFirst({ select: { id: true } })) !== null;
  }

  /** The past chat of a number that has no conversation yet: whoever writes from it is not a new customer. */
  waiting(phone: string): Promise<PastChat | null> {
    return this.prisma.pastChat.findFirst({ where: { phone, conversationId: null } });
  }

  /** Puts the past chat of this number above the conversation; true when there was one waiting. */
  async join(conversationId: string, phone: string, db: Tx = this.prisma): Promise<boolean> {
    // One past chat for each conversation: a customer who changed numbers may have a second one, which stays in the archive.
    if (await db.pastChat.count({ where: { conversationId } })) return false;
    const { count } = await db.pastChat.updateMany({ where: { phone, conversationId: null }, data: { conversationId } });
    return count === 1;
  }
}

const lastMessageOf = (m: { sentAt: Date; kind: PastChat['lastMessageKind']; body: string | null; fromStudio: boolean }) => ({
  lastMessageAt: m.sentAt,
  lastMessageKind: m.kind,
  // By characters, so an emoji at the edge is not cut in half.
  lastMessageBody: m.body && Array.from(m.body).slice(0, PREVIEW_LENGTH).join(''),
  lastMessageFromStudio: m.fromStudio,
});

function matching(q: string | undefined): Prisma.PastChatWhereInput {
  if (!q) return {};
  // Numbers are kept with the country code and typed without it: 052-811 finds +97252811.
  const digits = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, '').replace(/^0/, '') : '';
  const named = { contains: q, mode: 'insensitive' } as const;
  return { OR: [{ name: named }, { profileName: named }, ...(digits ? [{ phone: { contains: digits } }] : [])] };
}

const toDto = (row: PastChat): PastChatDto => ({
  id: row.id,
  name: row.name,
  profileName: row.profileName,
  phone: row.phone,
  conversationId: row.conversationId,
  messageCount: row.messageCount,
  lastMessageAt: row.lastMessageAt.toISOString(),
  lastMessageKind: row.lastMessageKind,
  lastMessagePreview: row.lastMessageBody ?? '',
  lastMessageFromStudio: row.lastMessageFromStudio,
});
