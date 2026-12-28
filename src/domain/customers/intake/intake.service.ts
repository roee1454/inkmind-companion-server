import { Injectable } from '@nestjs/common';
import { formatPhoneForDisplay } from '../../../platform/common/phone/phone.js';
import { sanitizeClientName } from '../../../platform/common/text/sanitization.js';
import type { Customer } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { RawReferral } from '../../../integrations/whatsapp/whatsapp.types.js';
import { detectCustomerSource } from './attribution.rules.js';
import { isPlaceholderSource, type SaidSource } from './source.rules.js';

/** What a customer's first and later WhatsApp messages tell us about them. */
@Injectable()
export class CustomerIntakeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The customer who wrote, created on their first message. Found by phone, or by WhatsApp's user id (BSUID) when the
   * user hides the number behind a username: such a customer is reached at the BSUID until the number is learned
   * (BC-076). A name and a source are filled in only while the record has none (or only the generic ones).
   * BC-103: the words of a message name a source only in the first one (the text a tracked link opens with); a later
   * "יש לכם אינסטגרם?" is not where the customer came from. What they say later is the interpreter's to read (`learnSource`).
   */
  async findOrCreate(input: {
    /** E.164 with a leading `+`; null for a user known only by a BSUID. */
    phone: string | null;
    userId?: string | null;
    name: string | null;
    /** The name the studio saved the contact under (BC-202): kept as written, and before the one they gave themselves. */
    savedName?: string | null;
    referral: RawReferral | undefined;
    body: string | undefined;
  }): Promise<Customer> {
    const { phone } = input;
    const userId = input.userId ?? null;
    const address = phone ?? userId;
    if (!address) throw new Error('a WhatsApp sender has neither a phone number nor a user id');
    const cleanName = input.savedName || sanitizeClientName(input.name);
    const existing = await this.find(phone, userId);
    const { source } = detectCustomerSource({
      referral: input.referral,
      text: { body: existing ? undefined : input.body },
    });
    if (existing) {
      const data: { name?: string; source?: string; whatsappUserId?: string; phone?: string; whatsappChatId?: string } = {};
      if (cleanName && !existing.name?.trim()) data.name = cleanName;
      // Fill the source only while it is unassigned or generic.
      if (source !== 'unknown' && isPlaceholderSource(existing.source)) data.source = source;
      if (userId && !existing.whatsappUserId) data.whatsappUserId = userId;
      // The number of a customer known only by a BSUID is now known: it becomes the address.
      if (phone && existing.phone !== phone && existing.phone === existing.whatsappUserId) Object.assign(data, { phone, whatsappChatId: phone });
      if (Object.keys(data).length === 0) return existing;
      return this.prisma.customer
        .update({ where: { id: existing.id }, data })
        .catch(() => existing);
    }
    try {
      return await this.prisma.customer.create({
        data: { name: cleanName ?? '', phone: address, whatsappChatId: phone, whatsappUserId: userId, source },
      });
    } catch (error) {
      // Two first messages of one new number raced: the other one created it.
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.customer.findUniqueOrThrow({ where: { phone: address } });
    }
  }

  /** The customer at this phone or BSUID, if there is one. */
  private async find(phone: string | null, userId: string | null): Promise<Customer | null> {
    return (
      (phone ? await this.prisma.customer.findUnique({ where: { phone } }) : null) ??
      (userId ? await this.prisma.customer.findUnique({ where: { whatsappUserId: userId } }) : null)
    );
  }

  /**
   * The customer changed their WhatsApp number (or WhatsApp gave them a new user id): the same customer keeps their
   * history at the new address. `conflict` when another customer already has it, for staff to merge by hand.
   */
  async changeAddress(change: { kind: 'number' | 'user_id'; previous: string; next: string }): Promise<{ customer: Customer | null; conflict: Customer | null }> {
    if (change.kind === 'number') {
      const customer = await this.prisma.customer.findUnique({ where: { phone: change.previous } });
      if (!customer) return { customer: null, conflict: null };
      const taken = await this.prisma.customer.findUnique({ where: { phone: change.next } });
      if (taken && taken.id !== customer.id) return { customer, conflict: taken };
      return { customer: await this.prisma.customer.update({ where: { id: customer.id }, data: { phone: change.next, whatsappChatId: change.next } }), conflict: null };
    }
    const customer = await this.prisma.customer.findUnique({ where: { whatsappUserId: change.previous } });
    if (!customer) return { customer: null, conflict: null };
    const taken = await this.prisma.customer.findUnique({ where: { whatsappUserId: change.next } });
    if (taken && taken.id !== customer.id) return { customer, conflict: taken };
    // A customer reached at the old BSUID is reached at the new one.
    const data = customer.phone === change.previous ? { whatsappUserId: change.next, phone: change.next } : { whatsappUserId: change.next };
    return { customer: await this.prisma.customer.update({ where: { id: customer.id }, data }), conflict: null };
  }

  /**
   * The customer staff name by phone, created when there is none. A name staff typed replaces one that
   * is only the phone number.
   */
  async findOrCreateByPhone(phone: string, name?: string): Promise<Customer> {
    const existing = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (!existing)
      return this.prisma.customer.create({
        data: { phone, name: name || formatPhoneForDisplay(phone) },
      });
    if (
      name &&
      (!existing.name ||
        existing.name === formatPhoneForDisplay(phone) ||
        existing.name === phone)
    )
      return this.prisma.customer.update({
        where: { id: existing.id },
        data: { name },
      });
    return existing;
  }

  /** BC-103: how the customer says they found the studio, kept unless a source is already known. */
  async learnSource(customerId: string, said: SaidSource): Promise<void> {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { source: true } });
    if (!customer || !isPlaceholderSource(customer.source)) return;
    await this.prisma.customer.update({ where: { id: customerId }, data: { source: said } });
  }

  /** A name the customer introduced themselves with, unless it is a staff member's. Returns the name now on the record. */
  async learnName(
    customer: Pick<Customer, 'id' | 'name'>,
    introduced: string,
  ): Promise<string | null> {
    if (customer.name?.trim()) return customer.name;
    const candidate = sanitizeClientName(introduced);
    if (!candidate) return null;
    const lower = candidate.toLowerCase();
    const staff = await this.prisma.staff
      .findMany({ select: { name: true } })
      .catch(() => []);
    const isStaffName = staff.some((s) => {
      const name = s.name.toLowerCase();
      return name && (name.includes(lower) || lower.includes(name));
    });
    if (isStaffName) return null;
    await this.prisma.customer
      .update({ where: { id: customer.id }, data: { name: candidate } })
      .catch(() => null);
    return candidate;
  }
}
