import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** BC-197. Only what is sent changes. `unread` and `archived` are the studio's, `pinned` and `muted` the caller's own. */
export const conversationMarksSchema = z
  .object({
    /** Leave it for later. There is no `false`: `POST /conversations/{id}/seen` reads it. */
    unread: z.literal(true).optional(),
    archived: z.boolean().optional(),
    /** At the top of the caller's inbox, up to 3 conversations (409 `pin_limit_reached`). */
    pinned: z.boolean().optional(),
    /** No push to the caller for the customer's messages; what the bot asks of staff still comes. */
    muted: z.boolean().optional(),
  })
  .refine((marks) => Object.values(marks).some((v) => v !== undefined), { message: 'יש לבחור לפחות סימון אחד' });

export class ConversationMarksDto extends createZodDto(conversationMarksSchema) {}
