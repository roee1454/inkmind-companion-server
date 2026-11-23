import { Prisma, type Customer } from '../../generated/prisma/client.js';
import { toCanonicalE164Phone } from '../../common/phone/phone.js';
import type { CustomerLifecycle } from './customer-lifecycle.rules.js';
import type {
  CreateCustomerDto,
  CustomerDto,
  UpdateCustomerDto,
} from './customers.dto.js';

export const blank = (value: string | null | undefined): string | null =>
  value?.trim() || null;

export function toCustomerDto(
  row: Customer,
  lifecycle: CustomerLifecycle = 'lead',
): CustomerDto {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    source: row.source,
    isVip: row.isVip,
    chatId: row.whatsappChatId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lifecycle,
    healthDeclarationSigned: row.healthDeclarationSigned,
    healthDeclarationDate: row.healthDeclarationDate?.toISOString() ?? null,
    healthDeclarationUrl: row.healthDeclarationUrl,
    allergies: row.allergies,
    medicalNotes: row.medicalNotes,
    healthDeclarationAnswers:
      (row.healthDeclarationAnswers as CustomerDto['healthDeclarationAnswers']) ??
      null,
  };
}

export function toCustomerCreateData(
  dto: CreateCustomerDto,
): Prisma.CustomerUncheckedCreateInput {
  return {
    phone: toCanonicalE164Phone(dto.phone),
    name: dto.name === undefined ? undefined : blank(dto.name),
    email: dto.email === undefined ? undefined : blank(dto.email),
    source: dto.source === undefined ? undefined : blank(dto.source),
    isVip: dto.isVip,
    healthDeclarationSigned: dto.healthDeclarationSigned,
    healthDeclarationDate: dto.healthDeclarationDate
      ? new Date(dto.healthDeclarationDate)
      : null,
    healthDeclarationUrl:
      dto.healthDeclarationUrl === undefined
        ? undefined
        : blank(dto.healthDeclarationUrl),
    allergies: dto.allergies === undefined ? undefined : blank(dto.allergies),
    medicalNotes:
      dto.medicalNotes === undefined ? undefined : blank(dto.medicalNotes),
    healthDeclarationAnswers:
      dto.healthDeclarationAnswers === null
        ? Prisma.DbNull
        : dto.healthDeclarationAnswers,
  };
}

export function toCustomerUpdateData(
  dto: UpdateCustomerDto,
): Prisma.CustomerUncheckedUpdateInput {
  return {
    phone: dto.phone === undefined ? undefined : toCanonicalE164Phone(dto.phone),
    name: dto.name === undefined ? undefined : blank(dto.name),
    email: dto.email === undefined ? undefined : blank(dto.email),
    source: dto.source === undefined ? undefined : blank(dto.source),
    isVip: dto.isVip,
    healthDeclarationSigned: dto.healthDeclarationSigned,
    healthDeclarationDate:
      dto.healthDeclarationDate === undefined
        ? undefined
        : dto.healthDeclarationDate
          ? new Date(dto.healthDeclarationDate)
          : null,
    healthDeclarationUrl:
      dto.healthDeclarationUrl === undefined
        ? undefined
        : blank(dto.healthDeclarationUrl),
    allergies: dto.allergies === undefined ? undefined : blank(dto.allergies),
    medicalNotes:
      dto.medicalNotes === undefined ? undefined : blank(dto.medicalNotes),
    healthDeclarationAnswers:
      dto.healthDeclarationAnswers === null
        ? Prisma.DbNull
        : dto.healthDeclarationAnswers,
  };
}
