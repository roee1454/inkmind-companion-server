import { Injectable, Logger } from '@nestjs/common';
import {
  decodeCursor,
  encodeCursor,
} from '../../platform/common/pagination/cursor.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Notification, Prisma } from '../../generated/prisma/client.js';
import type {
  NotificationKind,
  NotificationType,
} from '../../generated/prisma/enums.js';
import { EventsService } from '../../platform/events/events.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { reachesFilter } from './audience/audience.rules.js';
import {
  NotificationAudienceService,
  type NotificationSubject,
} from './audience/audience.service.js';
import { PushService } from './push.service.js';
import type {
  NotificationDto,
  NotificationListDto,
  NotificationSelectorDto,
  NotificationsQueryDto,
} from './notifications.dto.js';
import {
  conversationLink,
  WHATSAPP_PUSH_TITLE,
  whatsAppPushBody,
} from './notifications.rules.js';

export interface NewNotification {
  title: string;
  message: string;
  type: NotificationType;
  /** An app route, e.g. `/settings/customer-bot`. */
  link?: string;
  /** Whose matter it is, where the link is not a conversation's (BC-110). */
  about?: NotificationSubject;
}

const toDto = (row: Notification): NotificationDto => ({
  id: row.id,
  title: row.title,
  message: row.message,
  type: row.type,
  kind: row.kind,
  read: row.read,
  link: row.link,
  createdAt: row.createdAt.toISOString(),
});

/**
 * In-app notifications shared by the team: one row for everyone, read for everyone. Each staff member lists, counts,
 * reads and deletes only the ones that reach them at the level they chose, and the push goes to the same people
 * (BC-110). Creating one never fails the action that caused it.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly push: PushService,
    private readonly audience: NotificationAudienceService,
  ) {}

  /** A system notification (bot switched, rejected state move, ...). */
  async create({ about, ...input }: NewNotification): Promise<void> {
    await this.createAndPush(
      { ...input, kind: 'system' },
      {
        title: input.title,
        body: input.message,
        url: input.link ?? '/notifications',
      },
      about,
    );
  }

  /** A customer's WhatsApp message, shown in the notifications screen's WhatsApp tab (one thread per conversation). */
  async createWhatsAppMessage(input: {
    sender: string;
    preview: string;
    conversationId: string;
  }): Promise<void> {
    const link = conversationLink(input.conversationId);
    await this.createAndPush(
      {
        title: input.sender,
        message: input.preview,
        type: 'info',
        kind: 'whatsapp_message',
        link,
      },
      {
        title: WHATSAPP_PUSH_TITLE,
        body: whatsAppPushBody(input.sender, input.preview),
        url: link,
      },
    );
  }

  async list(
    query: NotificationsQueryDto,
    staffId: string,
  ): Promise<NotificationListDto> {
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !after) throw domainError('invalid_cursor');
    const reader = await this.audience.reader(staffId);
    if (query.alerting && !reader.enabled)
      return { items: [], nextCursor: null };
    const muted = query.alerting ? await this.audience.mutedBy(staffId) : [];
    const rows = await this.prisma.notification.findMany({
      where: {
        AND: [
          reachesFilter(reader),
          query.kind ? { kind: query.kind } : {},
          muted.length
            ? { NOT: { kind: 'whatsapp_message', link: { in: muted.map(conversationLink) } } }
            : {},
          after
            ? {
                OR: [
                  { createdAt: { lt: after.updatedAt } },
                  { createdAt: after.updatedAt, id: { lt: after.id } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toDto),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor(last.createdAt, last.id)
          : null,
    };
  }

  async unreadCount(staffId: string, kind?: NotificationKind): Promise<number> {
    return this.prisma.notification.count({
      where: {
        AND: [
          await this.reaching(staffId),
          { read: false, ...(kind ? { kind } : {}) },
        ],
      },
    });
  }

  /** Reads what the selector names among the notifications that reach the member: "all" never reads what another member alone sees. */
  async markRead(
    selector: NotificationSelectorDto,
    staffId: string,
  ): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: {
        AND: [
          await this.reaching(staffId),
          { read: false, ...this.where(selector) },
        ],
      },
      data: { read: true },
    });
    if (count > 0) this.events.emit({ type: 'notification.changed' });
    return count;
  }

  async remove(
    selector: NotificationSelectorDto,
    staffId: string,
  ): Promise<number> {
    const { count } = await this.prisma.notification.deleteMany({
      where: { AND: [await this.reaching(staffId), this.where(selector)] },
    });
    if (count > 0) this.events.emit({ type: 'notification.changed' });
    return count;
  }

  async removeOne(id: string, staffId: string): Promise<void> {
    if ((await this.remove({ ids: [id] }, staffId)) === 0)
      throw domainError('notification_not_found');
  }

  /** Opening or answering a conversation reads its message notifications too, so the WhatsApp tab does not keep listing them. */
  async markConversationMessagesRead(conversationId: string): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: {
        kind: 'whatsapp_message',
        read: false,
        link: conversationLink(conversationId),
      },
      data: { read: true },
    });
    if (count > 0) this.events.emit({ type: 'notification.changed' });
    return count;
  }

  private async reaching(
    staffId: string,
  ): Promise<Prisma.NotificationWhereInput> {
    return reachesFilter(await this.audience.reader(staffId));
  }

  private where(
    selector: NotificationSelectorDto,
  ): Prisma.NotificationWhereInput {
    if (selector.ids) return { id: { in: selector.ids } };
    if (selector.kind) return { kind: selector.kind };
    return {};
  }

  private async createAndPush(
    data: Prisma.NotificationUncheckedCreateInput,
    payload: { title: string; body: string; url: string },
    about?: NotificationSubject,
  ): Promise<void> {
    try {
      const concerns = await this.audience.concerns({ link: data.link, about });
      const row = await this.prisma.notification.create({
        data: { ...data, concerns },
      });
      this.events.emit({
        type: 'notification.created',
        notificationId: row.id,
      });
      void this.push.broadcast(
        payload,
        await this.audience.pushRecipients(row),
      );
    } catch (error) {
      this.logger.warn(
        `Creating notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
