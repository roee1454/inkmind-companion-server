import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  ConversationStatus,
  MediaCategory,
} from '../../../generated/prisma/enums.js';
import { messageSchema } from '../../../domain/conversations/conversations.dto.js';

export const sendMessageSchema = z.object({
  body: z.string().max(4096).default(''),
  replyToWamid: z.string().nullable().optional(),
  /** A file to send with the message (base64, as the app picks it). */
  mediaData: z
    .object({
      base64: z.string().min(1),
      filename: z.string().min(1),
      mimeType: z.string().min(1),
    })
    .nullable()
    .optional(),
});

export const resumeBotSchema = z.object({
  /** An instruction for the bot, stamped as staff-only and never shown to the customer. */
  instruction: z.string().default(''),
  /** Run a bot turn right away (needs the 24-hour window to be open). */
  triggerTurn: z.boolean().default(true),
});

export const confirmCancellationSchema = z.object({
  appointmentId: z.string().optional(),
});

export const setMediaCategorySchema = z.object({
  category: z.enum(MediaCategory).nullable(),
});

export const sendTemplateSchema = z.object({
  templateName: z.string().min(1),
  languageCode: z.string().default('he'),
  parameters: z.array(z.string()).default([]),
  renderedBody: z.string().optional(),
});

export const startWithTemplateSchema = sendTemplateSchema.extend({
  customerId: z.string().optional(),
  phone: z.string().optional(),
  customerName: z.string().optional(),
  initialStatus: z
    .enum([ConversationStatus.bot_active, ConversationStatus.staff_handling])
    .default('bot_active'),
});

export const okSchema = z.object({ ok: z.literal(true) });

export const connectionStatusSchema = z.object({ configured: z.boolean() });

export const appointmentSummarySchema = z.object({
  id: z.string(),
  status: z.string(),
  type: z.enum(['tattoo', 'sketch']),
  tattooDescription: z.string(),
  staffName: z.string().nullable(),
  /** YYYY-MM-DD, in the studio's day. */
  date: z.string(),
  /** HH:MM */
  timeSlot: z.string(),
  durationMinutes: z.number().int(),
  priceMinIls: z.number().int().nullable(),
  priceMaxIls: z.number().int().nullable(),
  depositAmount: z.number().int().nullable(),
  depositPaid: z.boolean(),
  slotConfirmed: z.boolean(),
  healthDeclarationSigned: z.boolean(),
  healthDeclarationDate: z.iso.datetime().nullable(),
  healthDeclarationFileUrl: z.string().nullable(),
  medicalNotes: z.string().nullable(),
  healthDeclarationAnswers: z.record(z.string(), z.unknown()).nullable(),
  allergies: z.string().nullable(),
  paymentReceiptUrl: z.string().nullable(),
  referenceImages: z.array(z.string()),
  createdAt: z.iso.datetime().nullable(),
});

/** `null` when the customer has nothing to price or approve. */
export const appointmentSummaryResultSchema = z.object({
  summary: appointmentSummarySchema.nullable(),
});

export const templateParamSchema = z.object({
  index: z.number().int(),
  label: z.string(),
  placeholder: z.string(),
  example: z.string().optional(),
});

export const templatesSchema = z.object({
  templates: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      displayName: z.string(),
      description: z.string(),
      language: z.string(),
      category: z.string(),
      status: z.string(),
      bodyText: z.string(),
      params: z.array(templateParamSchema),
    }),
  ),
  hasApprovedTemplates: z.boolean(),
});

export const startWithTemplateResultSchema = z.object({
  conversationId: z.string(),
  message: messageSchema,
});

export class SendMessageDto extends createZodDto(sendMessageSchema) {}
export class ResumeBotDto extends createZodDto(resumeBotSchema) {}
export class ConfirmCancellationDto extends createZodDto(
  confirmCancellationSchema,
) {}
export class SetMediaCategoryDto extends createZodDto(setMediaCategorySchema) {}
export class SendTemplateDto extends createZodDto(sendTemplateSchema) {}
export class StartWithTemplateDto extends createZodDto(
  startWithTemplateSchema,
) {}
export class OkDto extends createZodDto(okSchema) {}
export class ConnectionStatusDto extends createZodDto(connectionStatusSchema) {}
export class AppointmentSummaryResultDto extends createZodDto(
  appointmentSummaryResultSchema,
) {}
export class TemplatesDto extends createZodDto(templatesSchema) {}
export class StartWithTemplateResultDto extends createZodDto(
  startWithTemplateResultSchema,
) {}
