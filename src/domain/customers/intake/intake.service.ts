import { Injectable } from '@nestjs/common';
import { formatPhoneForDisplay } from '../../../platform/common/phone/phone.js';
import { sanitizeClientName } from '../../../platform/common/text/sanitization.js';
import type { Customer } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { RawReferral } from '../../../integrations/whatsapp/whatsapp.types.js';
import { detectCustomerSource } from './attribution.rules.js';

/** What a customer's first and later WhatsApp messages tell us about them. */
@Injectable()
export class CustomerIntakeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The customer of this phone, created on their first message. A name and a source are filled in only
   * while the record has none (or only the generic ones).
   */
  async findOrCreate(input: {
    phone: string;
    name: string | null;
    referral: RawReferral | undefined;
    body: string | undefined;
  }): Promise<Customer> {
    const { phone } = input;
    const cleanName = sanitizeClientName(input.name);
    const { source } = detectCustomerSource({
      referral: input.referral,
      text: { body: input.body },
    });
    const existing = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (existing) {
      const data: { name?: string; source?: string } = {};
      if (cleanName && !existing.name?.trim()) data.name = cleanName;
      // Fill the source only while it is unassigned or generic.
      if (
        source !== 'unknown' &&
        (!existing.source ||
          existing.source === 'unknown' ||
          existing.source === 'whatsapp')
      ) {
        data.source = source;
      }
      if (Object.keys(data).length === 0) return existing;
      return this.prisma.customer
        .update({ where: { id: existing.id }, data })
        .catch(() => existing);
    }
    try {
      return await this.prisma.customer.create({
        data: { name: cleanName ?? '', phone, whatsappChatId: phone, source },
      });
    } catch (error) {
      // Two first messages of one new number raced: the other one created it.
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.customer.findUniqueOrThrow({ where: { phone } });
    }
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
