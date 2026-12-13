import { z } from 'zod';
import { minutesToTime } from '../../../platform/common/time/date-utils.js';
import { DETERMINISTIC_TEMPLATES } from '../../../domain/whatsapp/customer-text.rules.js';
import {
  sendDeterministicMessage,
  type ToolFactoryContext,
} from './bot-tool.tools.js';

/** Local midnight of a `YYYY-MM-DD` date. */
const startOfDay = (ymd: string) => new Date(`${ymd}T00:00:00`);
const dottedDate = (ymd: string) => ymd.split('-').reverse().join('.');

/**
 * Nothing offers a freed slot to the people waiting (BC-021 parked the matcher), so every entry is a
 * notification for staff to act on, and the customer is never promised that the studio writes first.
 */
export function buildWaitlistTools(ctx: ToolFactoryContext) {
  const { customerId, transitionState, notifyStaff, botTool, services } = ctx;
  const { active, waitlist } = services;

  return {
    flag_earlier_preference: botTool(
      'מוסיף את הלקוח לרשימת המתנה למשבצת מוקדמת יותר מהתור הקיים שלו ומעדכן את הצוות. יש להשתמש בכלי זה כשהלקוח מביע רצון למועד מוקדם יותר מהתור שכבר נקבע לו, גם אם כרגע אין משבצת כזו פנויה. אין פנייה אוטומטית ללקוח: הצוות בודק אם מתפנה משבצת.',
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
          ? await active.forBot(customerId, appointmentId)
          : ((await active.activeAppointments(customerId)).find(
              (a) => a.status === 'confirmed',
            ) ?? null);
        if (!appointment || appointment.status !== 'confirmed') {
          return {
            status: 'error',
            message:
              'לא נמצא תור מאושר ללקוח הזה כרגע — אי אפשר להוסיף לרשימת המתנה להקדמה.',
          };
        }
        const existing = await waitlist.watchingFor(customerId, appointment.id);
        if (existing) {
          return {
            status: 'success',
            message:
              'הלקוח כבר ברשימת ההמתנה למשבצת מוקדמת יותר עבור תור זה — אין צורך להוסיף שוב.',
          };
        }
        await waitlist.add({
          customerId,
          currentAppointmentId: appointment.id,
          source: 'ai_bot',
          notBefore: notBefore ? startOfDay(notBefore) : null,
        });
        const at = appointment.startTime;
        await notifyStaff(
          'בקשה להקדים תור',
          `הלקוח מבקש להקדים את התור שלו (${at.toLocaleDateString('he-IL')} בשעה ${minutesToTime(at.getHours() * 60 + at.getMinutes())} אצל ${appointment.staff?.name || 'המקעקע'})${notBefore ? `, לא לפני ${dottedDate(notBefore)}` : ''}. אין הצעה אוטומטית: אם מתפנה מועד מוקדם יותר, פנו אליו.`,
        );
        return {
          status: 'success',
          message:
            'הבקשה להקדים נרשמה והצוות קיבל עליה התראה. אמור/אמרי ללקוח בקצרה שהעברת לצוות את הבקשה להקדים. אל תבטיח/י שנפנה אליו או שיתפנה מועד מוקדם יותר.',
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
        const activeAppointment = await active
          .forBot(customerId)
          .catch(() => null);
        try {
          await waitlist.add({
            customerId,
            ...(activeAppointment
              ? { currentAppointmentId: activeAppointment.id }
              : {}),
            preferredStaffId: staffId || null,
            notBefore: preferredDate ? startOfDay(preferredDate) : null,
            source: 'ai_bot',
            notes: notes || 'רישום יזום ע"י הבוט',
          });
        } catch (error) {
          console.warn('[join_waitlist] Error creating waitlist entry:', error);
        }
        const artist = staffId
          ? (await services.studio.activeArtists()).find(
              (a) => a.id === staffId,
            )
          : undefined;
        await notifyStaff(
          'בקשה לרשימת המתנה',
          `הלקוח ביקש להירשם לרשימת ההמתנה${artist ? ` אצל ${artist.name}` : ''}${preferredDate ? `, מתאריך ${dottedDate(preferredDate)}` : ''}${notes ? `. הערות: ${notes}` : ''}. אין הצעה אוטומטית: אם מתפנה מועד מתאים, פנו אליו.`,
        );
        await transitionState('WAITLIST', { reason: 'join_waitlist' });
        await sendDeterministicMessage(
          ctx,
          DETERMINISTIC_TEMPLATES.waitlistJoined(),
        );
        return {
          status: 'success',
          message:
            'הלקוח נרשם לרשימת ההמתנה, מצב השיחה הועבר ל-WAITLIST והצוות קיבל התראה. אל תבטיח שנפנה אליו ראשונים: אם יתפנה מועד מתאים, הצוות יבדוק ויחזור אליו.',
        };
      },
    ),
  };
}
