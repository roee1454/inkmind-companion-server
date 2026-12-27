import { Injectable } from '@nestjs/common';
import type { NotificationKind } from '../../../generated/prisma/enums.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { conversationIdOf } from '../notifications.rules.js';
import { reaches, type NotificationReader } from './audience.rules.js';

/** What a notification is about, where its link does not say: a link to a conversation already names the customer. */
export interface NotificationSubject {
  customerId?: string | null;
  /** Staff it concerns besides the customer's own artists: the artist of the appointment it reports. */
  staffIds?: readonly (string | null | undefined)[];
}

/** Who a notification concerns and who it reaches (BC-110). Reads other modules' tables, writes none. */
@Injectable()
export class NotificationAudienceService {
  constructor(private readonly prisma: PrismaService) {}

  /** The active staff a new notification concerns: the customer's artists and the staff its cause named. */
  async concerns(input: {
    link?: string | null;
    about?: NotificationSubject;
  }): Promise<string[]> {
    const ids = new Set<string>();
    for (const id of input.about?.staffIds ?? []) if (id) ids.add(id);
    const customerId =
      input.about?.customerId ?? (await this.customerOf(input.link));
    if (customerId)
      for (const id of await this.artistsOf(customerId)) ids.add(id);
    if (ids.size === 0) return [];
    const active = await this.prisma.staff.findMany({
      where: { id: { in: [...ids] }, active: true },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return active.map((s) => s.id);
  }

  /**
   * The staff a push of this notification goes to: active, with notifications on, and reached at their level. A customer's
   * message does not ring for a member who muted the conversation (BC-197); what the bot asks of staff still does.
   */
  async pushRecipients(notification: {
    kind: NotificationKind;
    concerns: readonly string[];
    link?: string | null;
  }): Promise<string[]> {
    const conversationId = notification.kind === 'whatsapp_message' && notification.link ? conversationIdOf(notification.link) : null;
    const staff = await this.prisma.staff.findMany({
      where: {
        active: true,
        notificationsEnabled: true,
        ...(conversationId ? { conversationPrefs: { none: { conversationId, mutedAt: { not: null } } } } : {}),
      },
      select: { id: true, role: true, notificationLevel: true },
    });
    return staff
      .filter((s) =>
        reaches(
          { id: s.id, role: s.role, level: s.notificationLevel },
          notification,
        ),
      )
      .map((s) => s.id);
  }

  async reader(
    staffId: string,
  ): Promise<NotificationReader & { enabled: boolean }> {
    const row = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { role: true, notificationLevel: true, notificationsEnabled: true },
    });
    if (!row) throw domainError('unauthorized');
    return {
      id: staffId,
      role: row.role,
      level: row.notificationLevel,
      enabled: row.notificationsEnabled,
    };
  }

  /** The conversations the member muted. */
  async mutedBy(staffId: string): Promise<string[]> {
    const rows = await this.prisma.conversationPreference.findMany({
      where: { staffId, mutedAt: { not: null } },
      select: { conversationId: true },
    });
    return rows.map((r) => r.conversationId);
  }

  private async customerOf(link?: string | null): Promise<string | null> {
    const conversationId = link ? conversationIdOf(link) : null;
    if (!conversationId) return null;
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { customerId: true },
    });
    return conversation?.customerId ?? null;
  }

  /**
   * The artists of the customer's open matters. A customer with none is still the customer of the artist who saw them
   * last, so a question about healing, or a customer who comes back, reaches that artist and not only the managers.
   */
  private async artistsOf(customerId: string): Promise<string[]> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        conversation: { select: { assignedStaffId: true } },
        appointments: {
          where: { status: { in: ['pending', 'confirmed'] } },
          select: { staffId: true },
        },
        bookingRequests: {
          where: { state: { notIn: ['approved', 'cancelled', 'abandoned'] } },
          select: { staffId: true },
        },
        projects: {
          where: { stage: { notIn: ['completed', 'lost'] } },
          select: { primaryStaffId: true },
        },
      },
    });
    if (!customer) return [];
    const open = [
      customer.conversation?.assignedStaffId,
      ...customer.appointments.map((a) => a.staffId),
      ...customer.bookingRequests.map((r) => r.staffId),
      ...customer.projects.map((p) => p.primaryStaffId),
    ].filter((id): id is string => Boolean(id));
    if (open.length > 0) return open;
    const last = await this.prisma.appointment.findFirst({
      where: {
        customerId,
        staffId: { not: null },
        status: { in: ['completed', 'no_show'] },
      },
      orderBy: { startTime: 'desc' },
      select: { staffId: true },
    });
    return last?.staffId ? [last.staffId] : [];
  }
}
