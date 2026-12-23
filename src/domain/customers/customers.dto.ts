import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { BLACKLIST_NOTE_MAX, BLACKLIST_REASONS } from './blacklist/blacklist.rules.js';

export const lifecycleSchema = z.enum([
  'lead',
  'prospect',
  'client',
  'returning',
  'dormant',
]);

/** Answers of the health declaration form, as the app stores them. */
export const healthAnswersSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]),
);

export const blacklistReasonSchema = z.enum(BLACKLIST_REASONS);

/** BC-102: why and since when a customer is on the studio's blacklist. They are still served; this is a warning for staff. */
export const customerBlacklistSchema = z.object({
  /** `no_show` did not come to an appointment, `abusive` cursed or insulted, `unpleasant` was unpleasant to deal with, `other` is said in the note. */
  reason: blacklistReasonSchema,
  /** What happened, in the studio's words (or the customer's own words when the bot marked them). */
  note: z.string().nullable(),
  since: z.iso.datetime(),
  /** `bot`: the bot marked the customer after an abusive message. */
  by: z.enum(['staff', 'bot']),
  /** The member who marked them; null for the bot and for a member who was since removed. */
  staffId: z.string().nullable(),
  staffName: z.string().nullable(),
});

export const customerSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string(),
  email: z.string().nullable(),
  source: z.string().nullable(),
  isVip: z.boolean(),
  chatId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Derived from the customer's projects every time; never stored. */
  lifecycle: lifecycleSchema,
  healthDeclarationSigned: z.boolean(),
  healthDeclarationDate: z.iso.datetime().nullable(),
  healthDeclarationUrl: z.string().nullable(),
  allergies: z.string().nullable(),
  medicalNotes: z.string().nullable(),
  healthDeclarationAnswers: healthAnswersSchema.nullable(),
  /** Null when the customer is not on the blacklist. */
  blacklist: customerBlacklistSchema.nullable(),
});

export const customerListSchema = z.object({
  items: z.array(customerSchema),
  /** Pass back as `cursor` for the next page; null on the last one. */
  nextCursor: z.string().nullable(),
});

export const customersQuerySchema = z.object({
  /** Name, email or phone (any format). */
  q: z.string().trim().max(100).optional(),
  /** `recent` = last updated first, `name` = Hebrew order. */
  sort: z.enum(['recent', 'name']).default('recent'),
  /** Only customers changed after this moment, for syncing a local copy. */
  updatedSince: z.iso.datetime().optional(),
  /** `true`: only customers on the blacklist, the last one marked first. `false`: only the others. */
  blacklisted: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().optional(),
});

const optionalText = z.string().trim().max(500).nullable().optional();
const fields = {
  name: optionalText,
  email: optionalText,
  source: optionalText,
  isVip: z.boolean().optional(),
  healthDeclarationSigned: z.boolean().optional(),
  healthDeclarationDate: z.iso.datetime().nullable().optional(),
  healthDeclarationUrl: optionalText,
  allergies: optionalText,
  medicalNotes: optionalText,
  healthDeclarationAnswers: healthAnswersSchema.nullable().optional(),
};

/** Any phone format; it is stored as E.164. */
const phone = z.string().trim().min(1, 'נא להזין מספר טלפון');

export const createCustomerSchema = z.object({ phone, ...fields });
export const updateCustomerSchema = z.object({
  phone: phone.optional(),
  ...fields,
});

export const blacklistCustomerSchema = z.object({
  reason: blacklistReasonSchema,
  /** Required when the reason is `other`; empty text clears it. */
  note: z.string().trim().max(BLACKLIST_NOTE_MAX).nullable().optional(),
});

export class CustomerDto extends createZodDto(customerSchema) {}
export class BlacklistCustomerDto extends createZodDto(blacklistCustomerSchema) {}
export class CustomerListDto extends createZodDto(customerListSchema) {}
export class CustomersQueryDto extends createZodDto(customersQuerySchema) {}
export class CreateCustomerDto extends createZodDto(createCustomerSchema) {}
export class UpdateCustomerDto extends createZodDto(updateCustomerSchema) {}
