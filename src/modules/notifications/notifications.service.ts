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
import { PushService } from '../devices/push.service.js';
import type {
  NotificationDto,
  NotificationListDto,
  NotificationSelectorDto,
  NotificationsQueryDto,
} from './notifications.dto.js';
import { conversationLink, whatsAppPushTitle } from './notifications.rules.js';

export interface NewNotification {
  title: string;
  message: string;
  type: NotificationType;
  /** An app route, e.g. `/settings/ai`. */
  link?: string;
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
 * In-app notifications shared by the whole team (a notification is read for everyone, as before),
 * with a push to every registered device when one is created. Creating one never fails the action
 * that caused it.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly push: PushService,
  ) {}

  /** A system notification (bot switched, rejected state move, ...). */
  async create(input: NewNotification): Promise<void> {
    await this.createAndPush(
      { ...input, kind: 'system' },
      {
        title: input.title,
        body: input.message,
        url: input.link ?? '/notifications',
      },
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
        title: whatsAppPushTitle(input.sender),
        body: input.preview,
        url: link,
      },
    );
  }

  async list(query: NotificationsQueryDto): Promise<NotificationListDto> {
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !after)
      throw domainError(400, 'invalid_cursor', 'מצביע העמוד אינו תקין.');
    const rows = await this.prisma.notification.findMany({
      where: {
        AND: [
          query.kind ? { kind: query.kind } : {},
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

  unreadCount(kind?: NotificationKind): Promise<number> {
    return this.prisma.notification.count({
      where: { read: false, ...(kind ? { kind } : {}) },
    });
  }

  async markRead(selector: NotificationSelectorDto): Promise<number> {
    const { count } = await this.prisma.notification.updateMany({
      where: { read: false, ...this.where(selector) },
      data: { read: true },
    });
    if (count > 0) this.events.emit({ type: 'notification.changed' });
    return count;
  }

  async remove(selector: NotificationSelectorDto): Promise<number> {
    const { count } = await this.prisma.notification.deleteMany({
      where: this.where(selector),
    });
    if (count > 0) this.events.emit({ type: 'notification.changed' });
    return count;
  }

  async removeOne(id: string): Promise<void> {
    if ((await this.remove({ ids: [id] })) === 0)
      throw domainError(404, 'notification_not_found', 'ההתראה לא נמצאה.');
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
  ): Promise<void> {
    try {
      const row = await this.prisma.notification.create({ data });
      this.events.emit({
        type: 'notification.created',
        notificationId: row.id,
      });
      void this.push.broadcast(payload);
    } catch (error) {
      this.logger.warn(
        `Creating notification failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
