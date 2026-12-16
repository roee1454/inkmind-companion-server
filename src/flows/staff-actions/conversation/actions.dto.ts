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
  /**
   * An id the app makes for this send (a UUID). Sending again with the same id returns the message already sent instead of
   * sending it twice (BC-068).
   */
  clientId: z.uuid().optional(),
});

export const resumeBotSchema = z.object({
  /** Run a bot turn right away (needs the 24-hour window to be open). */
  triggerTurn: z.boolean().default(true),
});

export const pauseBotSchema = z.object({
  /** When the bot answers again (B-60). */
  until: z.iso.datetime(),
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
export class PauseBotDto extends createZodDto(pauseBotSchema) {}
export class SetMediaCategoryDto extends createZodDto(setMediaCategorySchema) {}
export class SendTemplateDto extends createZodDto(sendTemplateSchema) {}
export class StartWithTemplateDto extends createZodDto(
  startWithTemplateSchema,
) {}
export class OkDto extends createZodDto(okSchema) {}
export class ConnectionStatusDto extends createZodDto(connectionStatusSchema) {}
export class TemplatesDto extends createZodDto(templatesSchema) {}
export class StartWithTemplateResultDto extends createZodDto(
  startWithTemplateResultSchema,
) {}
