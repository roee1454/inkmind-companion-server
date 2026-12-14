import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const botLevelOverrideSchema = z.object({
  /** This conversation's bot level; null follows the studio's (`/settings/customer-bot`). */
  level: z.enum(['off', 'supervised', 'free']).nullable(),
});
export class BotLevelOverrideDto extends createZodDto(botLevelOverrideSchema) {}
