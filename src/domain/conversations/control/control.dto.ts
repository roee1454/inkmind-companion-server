import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const botLevelOverrideSchema = z.object({
  /** This conversation's bot level; null follows the studio's (`/settings/customer-bot`). */
  level: z.enum(['off', 'supervised', 'free']).nullable(),
});
export class BotLevelOverrideDto extends createZodDto(botLevelOverrideSchema) {}

export const conversationLanguageSchema = z.object({
  /** The language the bot writes to this customer in: Hebrew or English (B-58). */
  language: z.enum(['he', 'en']),
});
export class ConversationLanguageDto extends createZodDto(conversationLanguageSchema) {}
