import { Injectable, Logger } from '@nestjs/common';
import type { WhatsAppInboundEvent } from '../../../integrations/whatsapp/whatsapp.types.js';
import { CustomerIntakeService } from '../../../domain/customers/intake/intake.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { normalizePhoneNumber } from '../../../platform/common/phone/phone.js';
import { identityNotice } from './meta-events.rules.js';

type IdentityEvent = Extract<WhatsAppInboundEvent, { kind: 'identity' }>;

/**
 * The customer changed their WhatsApp number (or WhatsApp gave them a new user id): the same customer, with their
 * conversation, appointments and payments, is reached at the new address, instead of a stranger appearing on their next
 * message (BC-076). When the new address already belongs to another customer, staff merge the two by hand.
 */
@Injectable()
export class IdentityChangeService {
  private readonly logger = new Logger(IdentityChangeService.name);

  constructor(
    private readonly intake: CustomerIntakeService,
    private readonly conversations: ConversationsService,
    private readonly notifications: NotificationsService,
  ) {}

  async apply(event: IdentityEvent): Promise<void> {
    const number = event.change === 'number';
    const previous = number ? normalizePhoneNumber(event.previous) : event.previous;
    const next = number ? normalizePhoneNumber(event.next) : event.next;
    const { customer, conflict } = await this.intake.changeAddress({ kind: event.change, previous, next });
    if (!customer) return;
    // A new BSUID changes nothing staff see; only a new number is worth telling.
    if (!number && !conflict) return;
    const conversation = await this.conversations.findByCustomer(customer.id);
    await this.notifications
      .create({
        ...identityNotice({ customer: customer.name || previous, next, conflict: conflict ? conflict.name || conflict.phone : null }),
        type: conflict ? 'warning' : 'info',
        ...(conversation ? { link: conversationLink(conversation.id) } : {}),
        about: { customerId: customer.id },
      })
      .catch((error: unknown) => this.logger.warn(`number change notice failed: ${String(error)}`));
  }
}
