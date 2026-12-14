import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const botDraftSchema = z.object({
  turnId: z.string(),
  text: z.string(),
  createdAt: z.iso.datetime(),
});

export const pendingBotDraftSchema = z.object({ draft: botDraftSchema.nullable() });
export class PendingBotDraftDto extends createZodDto(pendingBotDraftSchema) {}

export const sendBotDraftSchema = z.object({
  /** The text to send instead of the draft; omitted sends the draft as the bot wrote it. */
  text: z.string().trim().min(1).max(4096).optional(),
});
export class SendBotDraftDto extends createZodDto(sendBotDraftSchema) {}
