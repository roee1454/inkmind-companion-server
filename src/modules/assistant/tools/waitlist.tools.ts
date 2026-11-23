import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import { WaitlistStatus } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BotAppointmentsService } from '../../bot/bot-appointments.service.js';
import {
  AssistantMessageSender,
  NO_PHONE,
} from '../assistant-message-sender.service.js';
import {
  readTool,
  writeTool,
  type AssistantToolContext,
  type AssistantToolSet,
} from '../assistant-tool.js';
import type { McpActionDiff } from '../assistant.types.js';
import { WaitlistMatcherService } from '../waitlist-matcher.service.js';

const WAITLIST_STATUS_LABELS: Record<string, string> = {
  watching: 'ממתין/ה למשבצת מוקדמת',
  offered: 'הוצעה משבצת — ממתין לתשובה',
  customer_accepted: 'הלקוח/ה אישר/ה',
  customer_declined: 'הלקוח/ה דחה/תה',
  booked: 'נקבע תור',
  cancelled: 'הוסר/ה מהרשימה',
  expired: 'פג תוקף',
};

const slotLabel = (d: Date) =>
  `${toYmd(d)} ${minutesToTimeString(d.getHours() * 60 + d.getMinutes())}`;

@Injectable()
export class WaitlistAssistantTools implements AssistantToolSet {
  /** `offer_waitlist_slot` is only ever proposed by the matcher, never by the model, so it has no tool. */
  readonly writeTools: ReadonlySet<string> = new Set([
    'add_to_waitlist',
    'remove_from_waitlist',
    'offer_waitlist_slot',
  ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BotAppointmentsService,
    private readonly sender: AssistantMessageSender,
    private readonly matcher: WaitlistMatcherService,
  ) {}

  build(ctx: AssistantToolContext) {
    return {
      add_to_waitlist: writeTool(
        ctx,
        'add_to_waitlist',
        'מציע להוסיף לקוח/ה שיש לו/ה כבר תור, לרשימת המתנה למשבצת מוקדמת יותר. לעולם לא מוסיף מיד — רק מציג הצעה לאישור.',
        z.object({
          customerId: z.string(),
          preferredStaffId: z
            .string()
            .optional()
            .describe('אמן/ית מועדפ/ת — אם לא צוין, כל אמן/ית'),
          notBefore: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional()
            .describe('לא לפני תאריך זה — ברירת מחדל היום'),
        }),
        async ({ customerId, notBefore }) => {
          const customer = await this.prisma.customer.findUniqueOrThrow({
            where: { id: customerId },
          });
          const active = await this.bookings.activeAppointment(customerId);
          if (!active)
            throw new Error(
              'ללקוח/ה הזה/ו אין תור פעיל כרגע — אי אפשר להוסיף לרשימת המתנה למועד מוקדם יותר.',
            );
          return {
            summary: `הוספה לרשימת המתנה — ${customer.name || customer.phone}`,
            rows: [
              {
                label: customer.name || customer.phone || 'לקוח',
                before: `תור קיים: ${slotLabel(active.startTime)}`,
                after: `ברשימת המתנה למועד מוקדם יותר${notBefore ? ` (מ-${notBefore})` : ''}`,
              },
            ],
          } satisfies McpActionDiff;
        },
      ),

      list_waitlist: readTool(
        'מציג את רשימת ההמתנה למשבצות מוקדמות יותר, עם אפשרות סינון לפי סטטוס.',
        z.object({ status: z.enum(WaitlistStatus).optional() }),
        async ({ status }) => {
          const entries = await this.prisma.waitlistEntry.findMany({
            where: { status },
            include: { customer: true, currentAppointment: true },
            orderBy: { createdAt: 'desc' },
          });
          return {
            status: 'success',
            message: `נמצאו ${entries.length} רשומות ברשימת ההמתנה.`,
            data: entries.map((entry) => ({
              id: entry.id,
              customerName: entry.customer.name || entry.customer.phone || null,
              currentAppointment: entry.currentAppointment
                ? slotLabel(entry.currentAppointment.startTime)
                : null,
              status: entry.status,
              statusLabel: WAITLIST_STATUS_LABELS[entry.status] || entry.status,
            })),
          };
        },
      ),

      remove_from_waitlist: writeTool(
        ctx,
        'remove_from_waitlist',
        'מציע להסיר לקוח/ה מרשימת ההמתנה למועד מוקדם יותר. לעולם לא מסיר מיד — רק מציג הצעה לאישור.',
        z.object({ waitlistEntryId: z.string() }),
        async ({ waitlistEntryId }) => {
          const entry = await this.prisma.waitlistEntry.findUniqueOrThrow({
            where: { id: waitlistEntryId },
            include: { customer: true },
          });
          const name = entry.customer.name || 'לקוח';
          return {
            summary: `הסרה מרשימת ההמתנה — ${name}`,
            rows: [
              {
                label: name,
                before: WAITLIST_STATUS_LABELS[entry.status] || entry.status,
                after: 'הוסר/ה',
              },
            ],
          } satisfies McpActionDiff;
        },
      ),

      // Deliberately a read tool, not a write tool: it only records what staff already told the
      // assistant in plain language (the customer's own yes or no, relayed by staff), so it has no
      // independent side effect worth another approval. Its consequences (booking, or offering the
      // next candidate) each go through their own approval. A narrow, deliberate exception.
      record_waitlist_response: readTool(
        'רושם את תשובת הלקוח/ה (שהבעלים דיווח/ה עליה בצ׳אט) להצעת משבצת מוקדמת יותר — האם אישר/ה או דחה/תה.',
        z.object({
          waitlistEntryId: z.string(),
          customerAccepted: z.boolean(),
        }),
        ({ waitlistEntryId, customerAccepted }) =>
          this.recordResponse(waitlistEntryId, customerAccepted),
      ),
    };
  }

  /** The only place the waitlist write tools mutate, and where the matcher's `offer_waitlist_slot` finally sends its question. */
  async commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    if (toolName === 'add_to_waitlist') {
      const { customerId, preferredStaffId, notBefore } = args as {
        customerId: string;
        preferredStaffId?: string;
        notBefore?: string;
      };
      const active = await this.bookings.activeAppointment(customerId);
      if (!active) throw new Error('ללקוח/ה הזה/ו אין תור פעיל כרגע.');
      await this.prisma.waitlistEntry.create({
        data: {
          customerId,
          currentAppointmentId: active.id,
          preferredStaffId: preferredStaffId || null,
          notBefore: notBefore ? new Date(`${notBefore}T00:00:00`) : null,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      return 'הלקוח/ה נוסף/ה לרשימת ההמתנה.';
    }

    if (toolName === 'remove_from_waitlist') {
      const { waitlistEntryId } = args as { waitlistEntryId: string };
      await this.prisma.waitlistEntry.update({
        where: { id: waitlistEntryId },
        data: { status: 'cancelled', offeredAppointmentId: null },
      });
      return 'הוסר/ה מרשימת ההמתנה.';
    }

    if (toolName === 'offer_waitlist_slot') {
      const { waitlistEntryId } = args as { waitlistEntryId: string };
      const entry = await this.prisma.waitlistEntry.findUniqueOrThrow({
        where: { id: waitlistEntryId },
        include: { customer: true, offeredAppointment: true },
      });
      if (!entry.customer.phone) throw new Error(NO_PHONE);
      if (!entry.offeredAppointment)
        throw new Error('המשבצת המוצעת כבר אינה זמינה.');
      const start = entry.offeredAppointment.startTime;
      const time = minutesToTimeString(
        start.getHours() * 60 + start.getMinutes(),
      );
      const text = `היי! התפנתה אצלנו משבצת ב-${toYmd(start)} בשעה ${time} — מעוניינ/ת להעביר את התור שלך למועד הזה? תשמח/י לענות לנו כאן 🙂`;
      await this.sender.send(entry.customerId, text, actor);
      await this.prisma.waitlistEntry.update({
        where: { id: waitlistEntryId },
        data: { status: 'offered' },
      });
      return 'ההודעה נשלחה ללקוח/ה בהצלחה.';
    }

    throw new Error(`Unknown waitlist action: ${toolName}`);
  }

  private async recordResponse(
    waitlistEntryId: string,
    customerAccepted: boolean,
  ) {
    const entry = await this.prisma.waitlistEntry.findUniqueOrThrow({
      where: { id: waitlistEntryId },
      include: { customer: true, offeredAppointment: true },
    });
    const customerName = entry.customer.name || 'לקוח';
    const offered = entry.offeredAppointment;

    if (customerAccepted) {
      await this.prisma.waitlistEntry.update({
        where: { id: waitlistEntryId },
        data: { status: 'customer_accepted' },
      });
      if (!offered)
        return {
          status: 'error',
          message: 'לא נמצאה משבצת מוצעת פעילה עבור רשומה זו.',
        };
      const date = toYmd(offered.startTime);
      const timeSlot = minutesToTimeString(
        offered.startTime.getHours() * 60 + offered.startTime.getMinutes(),
      );
      return {
        status: 'success',
        message:
          `${customerName} אישר/ה. יש להשתמש בכלי create_appointment כדי להציע ליצור עבור ${customerName} תור חדש ` +
          `בתאריך ${date} שעה ${timeSlot} ` +
          `(משך ${offered.durationMinutes} דק', אצל staffId "${offered.staffId}", customerId "${entry.customerId}") — ` +
          `זהו האישור הסופי שהבעלים צריכ/ה לתת לפני שהתור נקבע בפועל. אחרי אישור התור, יש להשתמש ב-remove_from_waitlist כדי לסגור את רשומת ההמתנה.`,
        data: {
          customerId: entry.customerId,
          staffId: offered.staffId,
          date,
          timeSlot,
          durationMinutes: offered.durationMinutes,
        },
      };
    }

    await this.prisma.waitlistEntry.update({
      where: { id: waitlistEntryId },
      data: { status: 'customer_declined', offeredAppointmentId: null },
    });
    if (!offered)
      return { status: 'success', message: `${customerName} דחה/תה את ההצעה.` };
    await this.matcher.matchFreedSlot({
      id: offered.id,
      staffId: offered.staffId,
      startTime: offered.startTime,
      durationMinutes: offered.durationMinutes || 120,
    });
    return {
      status: 'success',
      message: `${customerName} דחה/תה את ההצעה. אם נמצא/ה עוד לקוח/ה מתאימ/ה ברשימת ההמתנה, נפתחה עבורו/ה הצעה חדשה בשיחה נפרדת. אם הבעלים מבקש/ת להפסיק להציע את המשבצת הזו, אין צורך בפעולה נוספת.`,
    };
  }
}
