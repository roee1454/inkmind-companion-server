import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  ConversationStatus,
  MediaCategory,
} from '../../../generated/prisma/enums.js';
import { messageSchema } from '../../../domain/conversations/conversations.dto.js';

export const sendMessageSchema = z.object({
  body: z.string().max(4096),
  replyToWamid: z.string().nullable().optional(),
  /**
   * An id the app makes for this send (a UUID). Sending again with the same id returns the message already sent instead of
   * sending it twice (BC-068).
   */
  clientId: z.uuid().optional(),
});

/** The text fields of a file upload (`multipart/form-data`, the file itself in `file`), BC-069. */
export const sendAttachmentSchema = z.object({
  /** Shown under a picture, a video or a file in WhatsApp. */
  caption: z.string().max(1024).default(''),
  /** The file's name as the customer sees it; the upload's own name when left out. */
  filename: z.string().max(200).optional(),
  replyToWamid: z.string().optional(),
  /** As in a text send (BC-068): the same id again answers with the message already sent. */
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

/** Exactly one emoji as phones send it: a skin tone or a joined family is still one. TypeScript's target is below the `v` flag. */
const ONE_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');

export const reactionSchema = z.object({
  /** One emoji, or null to take the studio's reaction back (BC-198). */
  emoji: z
    .string()
    .max(32)
    .refine((text) => ONE_EMOJI.test(text), { message: 'יש לבחור אימוג׳י אחד' })
    .nullable(),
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
      /** The name to send it by. */
      name: z.string(),
      /** The template of the catalog it is a wording of (BC-101); its own name for any other template. */
      key: z.string(),
      /** The studio's own wording, approved by Meta and sent in place of the original. */
      custom: z.boolean(),
      displayName: z.string(),
      description: z.string(),
      language: z.string(),
      category: z.string(),
      status: z.string(),
      /** The step of the customer's journey (1 to 7) it belongs to, null for a template only staff send. */
      step: z.number().int().nullable(),
      bodyText: z.string(),
      params: z.array(templateParamSchema),
    }),
  ),
  hasApprovedTemplates: z.boolean(),
  /** Every template the bot sends, once, whether or not Meta approved it. */
  catalog: z.array(
    z.object({
      name: z.string(),
      displayName: z.string(),
      description: z.string(),
      step: z.number().int().nullable(),
      approvedLanguages: z.array(z.string()),
    }),
  ),
});

export const startWithTemplateResultSchema = z.object({
  conversationId: z.string(),
  message: messageSchema,
});

export class SendMessageDto extends createZodDto(sendMessageSchema) {}
export class SendAttachmentDto extends createZodDto(sendAttachmentSchema) {}
export class ResumeBotDto extends createZodDto(resumeBotSchema) {}
export class PauseBotDto extends createZodDto(pauseBotSchema) {}
export class SetMediaCategoryDto extends createZodDto(setMediaCategorySchema) {}
export class ReactionDto extends createZodDto(reactionSchema) {}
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
