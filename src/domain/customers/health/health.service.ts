import { Injectable } from '@nestjs/common';
import {
  extractPhoneCandidates,
  toCanonicalE164Phone,
} from '../../../platform/common/phone/phone.js';
import type { Customer, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { HealthDeclarationFiling } from './health-declaration.rules.js';

/** Sources that only say "we do not know yet": a survey answer may replace them. */
const PLACEHOLDER_SOURCES = ['unknown', 'whatsapp', 'google_form'];

/** The customer's side of a submitted health declaration. */
@Injectable()
export class CustomerHealthService {
  constructor(private readonly prisma: PrismaService) {}

  /** Looks the customer up across the phone formats a form can hold, then by exact name. */
  async findForForm(phone: string, name?: string): Promise<Customer | null> {
    const candidates = extractPhoneCandidates(phone);
    const byPhone = await this.prisma.customer.findFirst({
      where: {
        OR: [
          { phone: { in: candidates } },
          { whatsappChatId: { in: candidates } },
        ],
      },
    });
    if (byPhone) return byPhone;
    return name && name.trim().length >= 2
      ? this.prisma.customer.findFirst({ where: { name: name.trim() } })
      : null;
  }

  /** Staff confirmed the declaration the customer sent. */
  async markSigned(customerId: string, at: Date): Promise<void> {
    await this.prisma.customer.update({
      where: { id: customerId },
      data: { healthDeclarationSigned: true, healthDeclarationDate: at },
    });
  }

  /** The customer sent a photo of the signed declaration instead of filling the form. */
  async fileSignedPhoto(
    customerId: string,
    url: string,
    at: Date,
  ): Promise<void> {
    await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        healthDeclarationUrl: url,
        healthDeclarationSigned: true,
        healthDeclarationDate: at,
      },
    });
  }

  /** Marks the declaration signed on the customer, creating the customer when the form's phone is new. */
  async file(filing: HealthDeclarationFiling): Promise<Customer> {
    const signed = {
      healthDeclarationSigned: true,
      healthDeclarationDate: filing.submittedAt,
      healthDeclarationAnswers: filing.answers as Prisma.InputJsonValue,
    };
    const existing = await this.findForForm(filing.phone, filing.name);
    if (!existing) {
      const phone = toCanonicalE164Phone(filing.phone);
      return this.prisma.customer.create({
        data: {
          name: filing.name,
          phone,
          whatsappChatId: phone,
          source: filing.source || 'google_form',
          ...signed,
          healthDeclarationUrl: filing.formUrl,
          allergies: filing.allergies,
          medicalNotes: filing.notes,
        },
      });
    }
    const placeholderSource =
      !existing.source || PLACEHOLDER_SOURCES.includes(existing.source);
    return this.prisma.customer.update({
      where: { id: existing.id },
      data: {
        ...signed,
        healthDeclarationUrl: filing.formUrl || existing.healthDeclarationUrl,
        allergies: filing.allergies || existing.allergies,
        medicalNotes: [existing.medicalNotes, filing.notes]
          .filter(Boolean)
          .join('\n---\n'),
        ...(filing.source && placeholderSource
          ? { source: filing.source }
          : {}),
      },
    });
  }
}
