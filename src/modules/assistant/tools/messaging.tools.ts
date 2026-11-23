import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  AssistantMessageSender,
  NO_PHONE,
} from '../assistant-message-sender.service.js';
import {
  writeTool,
  type AssistantToolContext,
  type AssistantToolSet,
} from '../assistant-tool.js';
import type { McpActionDiff } from '../assistant.types.js';

/** Outbound WhatsApp from the assistant: every send is proposed first and only goes out on approval. */
@Injectable()
export class MessagingAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set([
    'send_reminder',
    'send_update_message',
    'request_review',
  ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: AssistantMessageSender,
  ) {}

  build(ctx: AssistantToolContext) {
    const proposeSend = (
      toolName: string,
      description: string,
      summaryPrefix: string,
      textSchema: z.ZodString | z.ZodDefault<z.ZodString>,
    ) =>
      writeTool(
        ctx,
        toolName,
        description,
        z.object({ customerId: z.string(), text: textSchema }),
        async ({ customerId, text }) => {
          const customer = await this.prisma.customer.findUniqueOrThrow({
            where: { id: customerId },
          });
          if (!customer.phone) throw new Error(NO_PHONE);
          return {
            summary: `${summaryPrefix} — ${customer.name || customer.phone}`,
            rows: [{ label: 'תוכן ההודעה', before: '—', after: text }],
          } satisfies McpActionDiff;
        },
      );

    return {
      send_reminder: proposeSend(
        'send_reminder',
        'מציע לשלוח ללקוח/ה תזכורת בוואטסאפ (למשל על מקדמה שלא שולמה). לעולם לא שולח מיד — רק מציג הצעה לאישור.',
        'שליחת תזכורת',
        z.string().min(1).max(1000).describe('תוכן ההודעה שתישלח'),
      ),
      send_update_message: proposeSend(
        'send_update_message',
        'מציע לשלוח ללקוח/ה עדכון חופשי בוואטסאפ (למשל על שינוי מועד). לעולם לא שולח מיד — רק מציג הצעה לאישור.',
        'שליחת עדכון',
        z.string().min(1).max(1000),
      ),
      request_review: proposeSend(
        'request_review',
        'מציע לשלוח ללקוח/ה בקשת ביקורת בוואטסאפ, בדרך כלל אחרי תור שהושלם. לעולם לא שולח מיד — רק מציג הצעה לאישור.',
        'בקשת ביקורת',
        z
          .string()
          .min(1)
          .max(1000)
          .default('תודה שבחרת בנו! נשמח מאוד אם תשאיר/י לנו ביקורת קצרה 🙏'),
      ),
    };
  }

  /** The only place the messaging write tools actually send. */
  async commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    if (!this.writeTools.has(toolName))
      throw new Error(`Unknown messaging action: ${toolName}`);
    const { customerId, text } = args as { customerId: string; text: string };
    await this.sender.send(customerId, text, actor);
    return 'ההודעה נשלחה בהצלחה.';
  }
}
