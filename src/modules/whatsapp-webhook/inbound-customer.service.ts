import { Injectable } from '@nestjs/common';
import { sanitizeClientName } from '../../common/text/sanitization.js';
import type { Customer } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { ParsedInboundMessage } from '../../integrations/whatsapp/whatsapp.types.js';
import { detectCustomerSource } from '../customers/attribution.rules.js';
import { extractIntroducedName } from './inbound-media.rules.js';

/** Who wrote: the customer for a phone number, created on the first message, and what their messages tell us about them. */
@Injectable()
export class InboundCustomerService {
  constructor(private readonly prisma: PrismaService) {}

  async findOrCreate(
    phone: string,
    name: string | null,
    parsed: ParsedInboundMessage,
  ): Promise<Customer> {
    const cleanName = sanitizeClientName(name);
    const { source } = detectCustomerSource({
      referral: parsed.referral,
      text: { body: parsed.body },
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
      return this.prisma.customer.update({ where: { id: existing.id }, data });
    }
    try {
      return await this.prisma.customer.create({
        data: { name: cleanName ?? '', phone, whatsappChatId: phone, source },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.customer.findUniqueOrThrow({ where: { phone } });
    }
  }

  /** A name the customer introduced themselves with, when we do not know one yet and it is not a staff member's. */
  async learnName(
    customer: Customer,
    message: ParsedInboundMessage,
  ): Promise<void> {
    if (customer.name?.trim()) return;
    if (message.type !== 'text' && message.type !== 'audio') return;
    const introduced = message.body
      ? extractIntroducedName(message.body)
      : null;
    const candidate = introduced ? sanitizeClientName(introduced) : null;
    if (!candidate) return;
    const lower = candidate.toLowerCase();
    const staff = await this.prisma.staff.findMany({ select: { name: true } });
    const isStaffName = staff.some((s) => {
      const name = s.name.toLowerCase();
      return name && (name.includes(lower) || lower.includes(name));
    });
    if (isStaffName) return;
    await this.prisma.customer.update({
      where: { id: customer.id },
      data: { name: candidate },
    });
    customer.name = candidate;
  }
}
