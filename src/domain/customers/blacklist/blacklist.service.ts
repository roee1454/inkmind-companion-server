import { Injectable, Logger } from '@nestjs/common';
import type { Customer } from '../../../generated/prisma/client.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { recordTransition } from '../../../platform/history/history.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { conversationLink } from '../../notifications/notifications.rules.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { type BlacklistMark, type BlacklistReasonCode, blacklistWarning, botNote, cleanNote, noteMissing, returnedAfterSilence } from './blacklist.rules.js';

/** The app route of a customer's card. */
const customerLink = (customerId: string) => `/customers/${customerId}`;

/**
 * BC-102: the only writer of the blacklist fields of a customer. Staff put a customer on the list, change why, or take
 * them off; the bot puts one on after an abusive message. Every change leaves a row in `state_transitions`.
 */
@Injectable()
export class CustomerBlacklist {
  private readonly logger = new Logger(CustomerBlacklist.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Puts the customer on the list, or changes the reason and the note of one already on it (who and when stay). */
  async mark(customerId: string, input: { reason: BlacklistReasonCode; note?: string | null }, staffId: string, now = new Date()): Promise<Customer> {
    const note = cleanNote(input.note);
    if (noteMissing(input.reason, note)) throw domainError('blacklist_note_required');
    const row = await this.prisma.$transaction(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id: customerId }, select: { blacklistedAt: true } });
      if (!before) throw domainError('customer_not_found');
      const listed = before.blacklistedAt !== null;
      const after = await tx.customer.update({
        where: { id: customerId },
        data: { blacklistReason: input.reason, blacklistNote: note, ...(listed ? {} : { blacklistedAt: now, blacklistSource: 'staff', blacklistedByStaffId: staffId }) },
      });
      await recordTransition(tx, {
        entity: 'customers',
        entityId: customerId,
        from: listed ? 'blacklisted' : 'clear',
        to: 'blacklisted',
        event: listed ? 'blacklist_changed' : 'blacklisted',
        actor: `staff:${staffId}`,
        reason: input.reason,
        ...(note ? { meta: { note } } : {}),
      });
      return after;
    });
    this.announce(customerId);
    return row;
  }

  /** Takes the customer off the list. Null when the customer was not on it. */
  async clear(customerId: string, staffId: string): Promise<Customer | null> {
    const row = await this.prisma.$transaction(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id: customerId }, select: { blacklistedAt: true, blacklistReason: true } });
      if (!before) throw domainError('customer_not_found');
      if (!before.blacklistedAt) return null;
      const after = await tx.customer.update({
        where: { id: customerId },
        data: { blacklistedAt: null, blacklistReason: null, blacklistNote: null, blacklistSource: null, blacklistedByStaffId: null },
      });
      await recordTransition(tx, { entity: 'customers', entityId: customerId, from: 'blacklisted', to: 'clear', event: 'blacklist_cleared', actor: `staff:${staffId}`, reason: before.blacklistReason });
      return after;
    });
    if (row) this.announce(customerId);
    return row;
  }

  /**
   * The bot read an abusive message: the customer goes on the list with their own words as the note, and staff are told,
   * so a wrong mark is taken off in one press. A customer already on the list stays as staff marked them.
   * Never throws: the turn that called it goes on.
   */
  async markByBot(customerId: string, customerWords: string, now = new Date()): Promise<boolean> {
    try {
      const note = botNote(customerWords);
      const marked = await this.prisma.$transaction(async (tx) => {
        // Only a customer not on the list: two turns at once mark once.
        const { count } = await tx.customer.updateMany({
          where: { id: customerId, blacklistedAt: null },
          data: { blacklistedAt: now, blacklistReason: 'abusive', blacklistNote: note, blacklistSource: 'bot' },
        });
        if (!count) return null;
        await recordTransition(tx, { entity: 'customers', entityId: customerId, from: 'clear', to: 'blacklisted', event: 'blacklisted', actor: 'bot', reason: 'abusive', meta: { note } });
        return tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { name: true } });
      });
      if (!marked) return false;
      this.announce(customerId);
      await this.notifications.create({
        title: 'הבוט הוסיף לקוח לרשימת המושחרים',
        message: `הגיעה הודעה פוגענית מאת ${marked.name || 'לקוח'}, והבוט הוסיף לרשימת המושחרים. אם זו טעות, אפשר להסיר את הסימון בכרטיס הלקוח.`,
        type: 'warning',
        link: customerLink(customerId),
        about: { customerId },
      });
      return true;
    } catch (error) {
      this.logger.warn(`the bot could not blacklist customer=${customerId}: ${String(error)}`);
      return false;
    }
  }

  /** The mark of each of these customers who is on the list. */
  async marksOf(customerIds: readonly string[]): Promise<Map<string, BlacklistMark>> {
    if (!customerIds.length) return new Map();
    const rows = await this.prisma.customer.findMany({
      where: { id: { in: [...new Set(customerIds)] }, blacklistedAt: { not: null } },
      select: { id: true, blacklistReason: true, blacklistNote: true },
    });
    return new Map(rows.flatMap((r) => (r.blacklistReason ? [[r.id, { reason: r.blacklistReason, note: r.blacklistNote }] as const] : [])));
  }

  /**
   * A customer on the list wrote after a day of silence: staff are told who is writing, once, so they can decide how to
   * treat them before the conversation goes far. `messageId` is the message that just arrived. Never throws.
   */
  async tellStaffOnReturn(customer: Pick<Customer, 'id' | 'name' | 'blacklistedAt' | 'blacklistReason' | 'blacklistNote'>, message: { id: string; conversationId: string; at: Date }): Promise<boolean> {
    if (!customer.blacklistedAt || !customer.blacklistReason) return false;
    try {
      const previous = await this.prisma.message.findFirst({
        where: { conversationId: message.conversationId, direction: 'inbound', id: { not: message.id }, type: { not: 'reaction' } },
        orderBy: { timestamp: 'desc' },
        select: { timestamp: true },
      });
      if (!returnedAfterSilence(previous?.timestamp ?? null, message.at)) return false;
      await this.notifications.create({
        title: 'לקוח מושחר כתב לסטודיו',
        message: `הודעה חדשה מאת ${customer.name || 'לקוח'}. ${blacklistWarning({ reason: customer.blacklistReason, note: customer.blacklistNote })}.`,
        type: 'warning',
        link: conversationLink(message.conversationId),
      });
      return true;
    } catch (error) {
      this.logger.warn(`blacklist return notice failed customer=${customer.id}: ${String(error)}`);
      return false;
    }
  }

  private announce(customerId: string): void {
    this.events.emit({ type: 'customer.updated', customerId });
  }
}
