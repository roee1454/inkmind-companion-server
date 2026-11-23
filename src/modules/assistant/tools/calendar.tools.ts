import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import { PaymentMethod } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { kindOf } from '../../../domain/conversations/appointment-kind.rules.js';
import {
  writeTool,
  type AssistantToolContext,
  type AssistantToolSet,
} from '../assistant-tool.js';
import { APPOINTMENT_STATUS_LABELS } from '../assistant-labels.js';
import type { McpActionDiff } from '../assistant.types.js';
import { CalendarCommitsService } from './calendar-commits.service.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const EXCEPTION_DIFF_ROW = {
  label: 'שימו לב',
  before: '—',
  after:
    'מחוץ לשעות הפעילות הרגילות / ביום סגור — נקבע כהחרגה חד-פעמית לאחר אישור בעל/ת התור',
};

const dateTimeLabel = (d: Date) =>
  `${toYmd(d)} ${minutesToTimeString(d.getHours() * 60 + d.getMinutes())}`;

/**
 * The calendar's write tools. Everything goes through the same services the Companion uses
 * (`AppointmentsService`, `CloseSessionService.closeSession`), as the approving staff member, so the
 * assistant can never do what a person with that role could not.
 */
@Injectable()
export class CalendarAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set([
    'reschedule_appointment',
    'cancel_appointment',
    'create_appointment',
    'mark_appointment_status',
    'close_session',
    'block_artist_time',
  ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly commits: CalendarCommitsService,
  ) {}

  build(ctx: AssistantToolContext) {
    return {
      reschedule_appointment: writeTool(
        ctx,
        'reschedule_appointment',
        'מציע להעביר תור קיים למועד חדש (תאריך ושעה). לעולם לא מעביר מיד — רק מציג הצעה לאישור הבעלים. אם המועד חורג משעות הפעילות הרגילות, יש להסביר זאת קודם בשיחה ולקבל אישור להחרגה (allowException).',
        z.object({
          appointmentId: z.string().describe('מזהה התור להעברה'),
          newDate: ymd.describe('התאריך החדש YYYY-MM-DD'),
          newTimeSlot: hhmm.describe('השעה החדשה HH:MM'),
          allowException: z
            .boolean()
            .default(false)
            .optional()
            .describe('אישור חריגה חד-פעמית מחוץ לשעות הפעילות הרגילות'),
        }),
        async ({ appointmentId, newDate, newTimeSlot, allowException }) => {
          const appointment = await this.prisma.appointment.findUniqueOrThrow({
            where: { id: appointmentId },
            include: { customer: true },
          });
          const availability = await this.commits.assertSlot(
            appointment.staffId,
            newDate,
            newTimeSlot,
            (appointment.durationMinutes || 120) / 60,
            allowException,
            'יש לבחור מועד אחר.',
          );
          return {
            summary: `העברת תור — ${appointment.customer.name || 'לקוח'}`,
            rows: [
              {
                label: 'מועד התור',
                before: dateTimeLabel(appointment.startTime),
                after: `${newDate} ${newTimeSlot}`,
              },
              ...(availability.available ? [] : [EXCEPTION_DIFF_ROW]),
            ],
          } satisfies McpActionDiff;
        },
      ),

      cancel_appointment: writeTool(
        ctx,
        'cancel_appointment',
        'מציע לבטל תור קיים. לעולם לא מבטל מיד — רק מציג הצעה לאישור הבעלים.',
        z.object({
          appointmentId: z.string(),
          reason: z.string().optional().describe('סיבת הביטול (אופציונלי)'),
        }),
        async ({ appointmentId, reason }) => {
          const appointment = await this.prisma.appointment.findUniqueOrThrow({
            where: { id: appointmentId },
            include: { customer: true },
          });
          return {
            summary: `ביטול תור — ${appointment.customer.name || 'לקוח'}`,
            rows: [
              {
                label: 'סטטוס',
                before: `${dateTimeLabel(appointment.startTime)} (${APPOINTMENT_STATUS_LABELS[appointment.status] || appointment.status})`,
                after: `בוטל${reason ? ` (${reason})` : ''}`,
              },
            ],
          } satisfies McpActionDiff;
        },
      ),

      create_appointment: writeTool(
        ctx,
        'create_appointment',
        'מציע לקבוע תור חדש ביומן ללקוח/ה קיים/ת. לעולם לא קובע מיד — רק מציג הצעה לאישור הבעלים. אם המועד חורג משעות הפעילות, יש להסביר זאת ולקבל אישור להחרגה (allowException).',
        z.object({
          customerId: z.string().describe('מזהה הלקוח/ה'),
          staffId: z
            .string()
            .describe('מזהה איש/אשת הצוות (יש לאתר קודם עם list_staff לפי שם)'),
          date: ymd.describe('תאריך התור YYYY-MM-DD'),
          timeSlot: hhmm.describe('שעת התור HH:MM'),
          durationMinutes: z
            .number()
            .int()
            .min(15)
            .max(720)
            .default(120)
            .describe('משך התור בדקות'),
          tattooDescription: z
            .string()
            .optional()
            .describe('תיאור הקעקוע / מה עושים בתור'),
          status: z.enum(['pending', 'confirmed']).default('confirmed'),
          allowException: z
            .boolean()
            .default(false)
            .optional()
            .describe('אישור חריגה חד-פעמית מחוץ לשעות הפעילות'),
        }),
        async ({
          customerId,
          staffId,
          date,
          timeSlot,
          durationMinutes,
          tattooDescription,
          status,
          allowException,
        }) => {
          const customer = await this.prisma.customer.findUniqueOrThrow({
            where: { id: customerId },
          });
          const availability = await this.commits.assertSlot(
            staffId,
            date,
            timeSlot,
            durationMinutes / 60,
            allowException,
            'יש לבחור מועד אחר.',
          );
          return {
            summary: `קביעת תור חדש — ${customer.name || customer.phone}`,
            rows: [
              {
                label: customer.name || customer.phone || 'לקוח',
                before: '—',
                after: `${date} ${timeSlot} (${durationMinutes} דק') · ${APPOINTMENT_STATUS_LABELS[status]}${tattooDescription ? ` · ${tattooDescription}` : ''}`,
              },
              ...(availability.available ? [] : [EXCEPTION_DIFF_ROW]),
            ],
          } satisfies McpActionDiff;
        },
      ),

      mark_appointment_status: writeTool(
        ctx,
        'mark_appointment_status',
        'מציע לעדכן את סטטוס התור (מאושר / לא הגיע / בוטל, או הושלם עבור פגישת ייעוץ בלבד). לעולם לא מעדכן מיד — רק מציג הצעה לאישור הבעלים. שים לב: לסגירת סשן קעקוע שהסתיים יש להשתמש ב-close_session בלבד!',
        z.object({
          appointmentId: z.string(),
          status: z.enum(['confirmed', 'no_show', 'cancelled', 'completed']),
        }),
        async ({ appointmentId, status }) => {
          const appointment = await this.prisma.appointment.findUniqueOrThrow({
            where: { id: appointmentId },
            include: { customer: true },
          });
          this.commits.assertNotSessionCompletion(appointment, status);
          const name = appointment.customer.name || 'לקוח';
          return {
            summary: `עדכון סטטוס תור — ${name}`,
            rows: [
              {
                label: name,
                before:
                  APPOINTMENT_STATUS_LABELS[appointment.status] ||
                  appointment.status,
                after: APPOINTMENT_STATUS_LABELS[status] || status,
              },
            ],
          } satisfies McpActionDiff;
        },
      ),

      block_artist_time: writeTool(
        ctx,
        'block_artist_time',
        'חוסם זמן ספציפי ביומן של איש/אשת צוות (למשל עבור מילואים, סידורים, ישיבות או חופשה). שעות בחסימה לא יוצעו ללקוחות. תורים שכבר קיימים בטווח לא יזוזו. לעולם לא חוסם מיד — רק מציג הצעה לאישור.',
        z.object({
          staffId: z.string().describe('מזהה איש/אשת הצוות'),
          date: ymd.describe('תאריך החסימה YYYY-MM-DD'),
          timeSlot: hhmm.describe('שעת תחילת החסימה HH:MM'),
          durationHours: z
            .number()
            .min(0.5)
            .max(24 * 14)
            .default(2)
            .describe('משך החסימה בשעות (חופשה של כמה ימים: 24 לכל יום)'),
          reason: z
            .string()
            .default('חסימת זמן סטודיו')
            .describe('סיבת החסימה (למשל: מילואים, סידורים, ישיבה)'),
        }),
        async ({ staffId, date, timeSlot, durationHours, reason }) => {
          const staff = await this.prisma.staff.findUniqueOrThrow({
            where: { id: staffId },
          });
          return {
            summary: `חסימת זמן — ${staff.name || 'אמן/ית'}`,
            rows: [
              {
                label: staff.name || 'אמן/ית',
                before: '—',
                after: `${date} ${timeSlot} (${durationHours} שעות) · ${reason}`,
              },
            ],
          } satisfies McpActionDiff;
        },
      ),

      close_session: writeTool(
        ctx,
        'close_session',
        'מציע לסגור סשן קעקוע שהסתיים: רישום מחיר סופי (או ללא חיוב), ותיעוד התשלומים ששולמו במעמד הסגירה. לעולם לא סוגר מיד — רק מציג הצעה לאישור.',
        z.object({
          appointmentId: z.string().describe('מזהה התור (סשן הקעקוע)'),
          finalPrice: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe('מחיר סופי לתור (חובה אם לא סומן chargeWaived)'),
          chargeWaived: z
            .boolean()
            .default(false)
            .optional()
            .describe('האם הסשן בוצע ללא חיוב (למשל תיקון חינם במסגרת אחריות)'),
          payments: z
            .array(
              z.object({
                method: z.enum(PaymentMethod),
                amount: z.number().int().min(1).describe('סכום התשלום שנגבה'),
              }),
            )
            .default([])
            .optional()
            .describe('רשימת התשלומים ששולמו בסיום הסשן'),
          completesProject: z
            .boolean()
            .default(false)
            .optional()
            .describe('האם זה היה הסשן האחרון של הפרויקט והפרויקט הושלם'),
        }),
        async ({
          appointmentId,
          finalPrice,
          chargeWaived,
          payments = [],
          completesProject = false,
        }) =>
          this.closeSessionDiff(
            appointmentId,
            finalPrice,
            chargeWaived,
            payments,
            completesProject,
          ),
      ),
    };
  }

  commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    return this.commits.commit(toolName, args, actor);
  }

  private async closeSessionDiff(
    appointmentId: string,
    finalPrice: number | undefined,
    chargeWaived: boolean | undefined,
    payments: Array<{ method: string; amount: number }>,
    completesProject: boolean,
  ): Promise<McpActionDiff> {
    const appointment = await this.prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      include: { customer: true, project: true },
    });
    if (appointment.status === 'completed') throw new Error('הסשן כבר סגור.');
    if (appointment.status === 'cancelled')
      throw new Error('אי אפשר לסגור תור שבוטל.');
    if (kindOf(appointment) === 'consultation')
      throw new Error(
        'פגישת ייעוץ לא נסגרת בסגירת סשן — מעדכנים סטטוס להושלם.',
      );
    if (!chargeWaived && !(finalPrice && finalPrice > 0))
      throw new Error(
        'יש לציין מחיר סופי לתור או לסמן ללא חיוב (chargeWaived: true).',
      );

    const rows = [
      {
        label: 'תור',
        before: `${dateTimeLabel(appointment.startTime)} (${appointment.status})`,
        after: 'הושלם (סגור)',
      },
      {
        label: 'מחיר סופי',
        before: '—',
        after: chargeWaived ? 'ללא חיוב (0 ₪)' : `₪${finalPrice}`,
      },
      {
        label: 'תשלומים שהתקבלו',
        before: '—',
        after:
          payments.length > 0
            ? payments.map((p) => `₪${p.amount} ב-${p.method}`).join(', ')
            : 'ללא תשלום נוסף',
      },
    ];
    if (completesProject)
      rows.push({
        label: 'סיום פרויקט',
        before: 'פעיל',
        after: 'הפרויקט יושלם',
      });
    return {
      summary: `סגירת סשן — ${appointment.customer.name || 'לקוח ללא שם'} (${appointment.project?.title || 'פרויקט'})`,
      rows,
    };
  }
}
