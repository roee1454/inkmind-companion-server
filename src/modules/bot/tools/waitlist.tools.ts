import { z } from 'zod';
import { DETERMINISTIC_TEMPLATES } from '../../../integrations/ai/engine/deterministic-templates.js';
import { sendDeterministicMessage } from './deterministic-send.js';
import type { ToolFactoryContext } from './tool-context.js';

/** Local midnight of a `YYYY-MM-DD` date, as the old code stored it. */
const startOfDay = (ymd: string) => new Date(`${ymd}T00:00:00`);

export function buildWaitlistTools(ctx: ToolFactoryContext) {
  const { customerId, transitionState, botTool, services } = ctx;
  const { prisma, bookings } = services;

  return {
    flag_earlier_preference: botTool(
      'מוסיף את הלקוח לרשימת המתנה למשבצת מוקדמת יותר מהתור הקיים שלו. יש להשתמש בכלי זה כשהלקוח מביע רצון למועד מוקדם יותר מהתור שכבר נקבע לו, גם אם כרגע אין משבצת כזו פנויה — אם תתפנה משבצת מתאימה, הצוות ייצור איתו קשר.',
      z.object({
        appointmentId: z
          .string()
          .optional()
          .describe(
            'מזהה התור שעבורו מעוניינים להקדים אם ישנם מספר תורים פעילים',
          ),
        notBefore: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('לא לפני תאריך זה בפורמט YYYY-MM-DD — אם לא צוין, מהיום'),
      }),
      async ({ appointmentId, notBefore }) => {
        // Only a confirmed appointment can be brought forward; a hold is not booked yet.
        const appointment = appointmentId
          ? await bookings.activeAppointment(customerId, appointmentId)
          : ((await bookings.activeAppointments(customerId)).find(
              (a) => a.status === 'confirmed',
            ) ?? null);
        if (!appointment || appointment.status !== 'confirmed') {
          return {
            status: 'error',
            message:
              'לא נמצא תור מאושר ללקוח הזה כרגע — אי אפשר להוסיף לרשימת המתנה להקדמה.',
          };
        }
        const existing = await prisma.waitlistEntry.findFirst({
          where: {
            customerId,
            currentAppointmentId: appointment.id,
            status: 'watching',
          },
        });
        if (existing) {
          return {
            status: 'success',
            message:
              'הלקוח כבר ברשימת ההמתנה למשבצת מוקדמת יותר עבור תור זה — אין צורך להוסיף שוב.',
          };
        }
        await prisma.waitlistEntry.create({
          data: {
            customerId,
            currentAppointmentId: appointment.id,
            status: 'watching',
            source: 'ai_bot',
            notBefore: notBefore ? startOfDay(notBefore) : null,
          },
        });
        return {
          status: 'success',
          message:
            'הלקוח נוסף לרשימת ההמתנה למשבצת מוקדמת יותר. הודע/י לו בנימוס שניצור איתו קשר אם תתפנה משבצת מתאימה — אין הבטחה למועד מדויק.',
        };
      },
    ),

    join_waitlist: botTool(
      'מוסיף את הלקוח לרשימת ההמתנה של הסטודיו (Waitlist) ומעביר את השיחה למצב WAITLIST. יש להציע כלי זה ללקוח אך ורק כאשר המועד או השעה המבוקשים על ידו תפוסים ביומן, או כאשר הלקוח מבקש מפורשות להירשם לרשימת המתנה. אין להציע כלי זה ללקוח שמצא וסגר מועד פנוי.',
      z.object({
        staffId: z
          .string()
          .optional()
          .describe('מזהה האמן המועדף (staffId) אם נבחר'),
        preferredDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך חייב להיות בפורמט YYYY-MM-DD')
          .optional()
          .describe('תאריך מועדף או תאריך שממנו והלאה מעוניינים'),
        notes: z
          .string()
          .optional()
          .describe('הערות נוספות (סגנון, ימים מועדפים בשבוע וכו)'),
      }),
      async ({ staffId, preferredDate, notes }) => {
        const activeAppointment = await bookings
          .activeAppointment(customerId)
          .catch(() => null);
        try {
          await prisma.waitlistEntry.create({
            data: {
              customerId,
              ...(activeAppointment
                ? { currentAppointmentId: activeAppointment.id }
                : {}),
              preferredStaffId: staffId || null,
              notBefore: preferredDate ? startOfDay(preferredDate) : null,
              status: 'watching',
              source: 'ai_bot',
              notes: notes || 'רישום יזום ע"י הבוט',
            },
          });
        } catch (error) {
          console.warn('[join_waitlist] Error creating waitlist entry:', error);
        }
        await transitionState('WAITLIST', { reason: 'join_waitlist' });
        await sendDeterministicMessage(
          ctx,
          DETERMINISTIC_TEMPLATES.waitlistJoined(),
        );
        return {
          status: 'success',
          message:
            'הלקוח נרשם בהצלחה לרשימת ההמתנה ומצב השיחה הועבר ל-WAITLIST. הודע לו בחום שנפנה אליו ברגע שיתפנה מועד מתאים עקב ביטול.',
        };
      },
    ),
  };
}
