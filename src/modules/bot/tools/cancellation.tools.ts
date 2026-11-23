import { hasDeposit } from '../../../common/domain/deposit.js';
import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client.js';
import { timeOfDay } from '../../../common/time/date-utils.js';
import { stateAfterCancellation } from '../../conversation-state/after-cancellation.rules.js';
import { attribution } from '../../../common/domain/attribution.js';
import { conversationLink } from '../../notifications/notifications.rules.js';
import {
  BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION,
  depositStaffSummary,
} from '../../settings/policy/cancellation-policy.rules.js';
import type { ToolFactoryContext } from './tool-context.js';

export function buildCancellationTools(ctx: ToolFactoryContext) {
  const {
    conversationId,
    customerId,
    updateConversation,
    transitionState,
    notifyStaff,
    botTool,
    services,
  } = ctx;
  const { active: activeAppointments, appointments } = services;

  /**
   * Moves the conversation only if it was about the cancelled appointment: a customer booking another
   * piece keeps that flow when an older appointment is cancelled.
   */
  async function moveAfterCancellation(
    cancelled: 'pending' | 'confirmed',
    reason: string,
  ): Promise<void> {
    const otherUpcoming = (await activeAppointments.allForBot(customerId))
      .length;
    const next = stateAfterCancellation({
      state: ctx.conversationState,
      cancelled,
      otherUpcoming,
    });
    if (next)
      await transitionState(next, {
        reason,
        extra: { tattooInfo: Prisma.DbNull },
      });
  }

  const summaryOf = (
    appointments: Awaited<ReturnType<typeof activeAppointments.allForBot>>,
  ) =>
    appointments
      .map((a, idx) => {
        const typeLabel = a.kind === 'consultation' ? 'פגישת סקיצה' : 'קעקוע';
        const staffName = a.staff?.name || 'המקעקע';
        return `${idx + 1}. [מזהה: ${a.id}] ${typeLabel} בתאריך ${a.startTime.toLocaleDateString('he-IL')} בשעה ${timeOfDay(a.startTime)} אצל ${staffName}`;
      })
      .join('\n');

  return {
    request_reschedule: botTool(
      'מעביר בקשת שינוי מועד לצוות האנושי. לפני הקריאה לכלי, שאלו את הלקוח מה המועד המועדף עליו. אם ישנם מספר תורים פעילים, ציינו את appointmentId.',
      z.object({
        appointmentId: z
          .string()
          .optional()
          .describe('מזהה התור לשינוי מועד אם ללקוח יש מספר תורים פעילים'),
        details: z
          .string()
          .min(1)
          .describe('המועד המועדף החדש של הלקוח ופרטים נוספים'),
      }),
      async ({ appointmentId, details }) => {
        const active = await activeAppointments.allForBot(customerId);
        if (active.length === 0) {
          return {
            status: 'error',
            message:
              'לא נמצא ללקוח תור עתידי שאפשר להזיז. אם הלקוח רוצה לקבוע תור חדש, זה תהליך תיאום רגיל.',
          };
        }
        if (active.length > 1 && !appointmentId) {
          return {
            status: 'clarification_needed',
            message: `ללקוח יש מספר תורים עתידיים פעילים:\n${summaryOf(active)}\n\nשאל/י את הלקוח לאיזה מהתורים הכוונה כדי שנוכל להעביר את הבקשה המדויקת לצוות.`,
          };
        }
        await updateConversation({
          status: 'escalated',
          isStaffCalled: true,
          staffCallReason: 'reschedule_request',
        });
        await notifyStaff('בקשת שינוי מועד', details);
        return {
          status: 'success',
          message:
            'הצוות עודכן על בקשת שינוי המועד. הודע/י ללקוח בקצרה שחבר/ת צוות יאשר את המועד החדש בהקדם.',
        };
      },
    ),

    request_cancel: botTool(
      'מטפל בבקשת ביטול תור. אם מדובר בתור מאושר, מעביר את הבקשה לאישור הצוות. אם מדובר בהחזקה זמנית (Pending Hold), משחרר אותה מיידית.',
      z.object({
        appointmentId: z
          .string()
          .optional()
          .describe(
            'מזהה התור לביטול אם ידוע או אם ללקוח יש מספר תורים פעילים',
          ),
        details: z.string().optional().describe('מה הלקוח אמר לגבי הביטול'),
      }),
      async ({ appointmentId, details }) => {
        const active = await activeAppointments.allForBot(customerId);
        if (active.length === 0) {
          return {
            status: 'error',
            message:
              'לא נמצא תור פעיל לביטול עבור הלקוח הזה. שאל/י לפרטים נוספים, או קרא/י ל-call_staff עם unhandled_query אם עדיין לא ברור.',
          };
        }

        // Multi-appointment disambiguation (Bug 10).
        let appointment: (typeof active)[number] | null = null;
        if (appointmentId?.trim()) {
          appointment =
            active.find((a) => a.id === appointmentId.trim()) ?? null;
        } else if (active.length === 1) {
          appointment = active[0] ?? null;
        } else {
          return {
            status: 'clarification_needed',
            message: `ללקוח יש מספר תורים עתידיים פעילים:\n${summaryOf(active)}\n\nשאל/י את הלקוח באיזה מהתורים מדובר כדי שנוכל לטפל בביטול המדויק.`,
          };
        }
        if (!appointment) {
          return {
            status: 'error',
            message: 'לא נמצא תור פעיל התואם את המזהה שנמסר.',
          };
        }

        // Case 1: a pending hold is released at once, without the cutoff lockout (Bug 12).
        if (appointment.status === 'pending') {
          await appointments.cancel(
            appointment.id,
            attribution('customer', 'customer_request'),
          );
          await notifyStaff(
            'החזקה זמנית שוחררה לבקשת הלקוח',
            `הלקוח ביטל החזקה זמנית שטרם אושרה סופית.${details ? ` פירוט: ${details}` : ''}`,
            'info',
          );
          await moveAfterCancellation('pending', 'request_cancel_pending_hold');
          return {
            status: 'success',
            message:
              'ההחזקה הזמנית שוחררה בהצלחה והמשבצת בוטלה. הודע/י ללקוח בנעימות שהפרטים בוטלו ושלא חויב בשום תשלום.',
          };
        }

        // Case 2: a confirmed appointment.
        const cutoffHours = ctx.runtimeConfig?.cancellation.cutoffHours ?? 48;
        const hoursUntil =
          (appointment.startTime.getTime() - Date.now()) / (60 * 60 * 1000);
        const hasPaidDeposit =
          appointment.depositPaid && hasDeposit(appointment);
        const depositPolicyLine = hasPaidDeposit
          ? BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION
          : '';
        const depositSummary = depositStaffSummary(
          hasPaidDeposit ? (appointment.depositAmount ?? 0) : null,
          hoursUntil,
        );
        const dateLabel = appointment.startTime.toLocaleDateString('he-IL');

        // Tier 1: enough notice, the customer may cancel on their own.
        if (hoursUntil >= cutoffHours) {
          await appointments.cancel(
            appointment.id,
            attribution('customer', 'customer_request'),
          );
          await notifyStaff(
            'תור בוטל עצמאית על ידי הלקוח',
            `הלקוח ביטל תור מאושר (${dateLabel}) מעל ${cutoffHours} שעות מראש. ${depositSummary}.${details ? ` פירוט: ${details}` : ''}`,
            'info',
            conversationLink(conversationId),
          );
          await moveAfterCancellation(
            'confirmed',
            'request_cancel_autonomous_confirmed',
          );
          return {
            status: 'success',
            message: `התור בוטל בהצלחה במערכת וביומן.${depositPolicyLine} הודע ללקוח שהתור בוטל ושאם ירצה לקבוע מועד חדש נשמח לעזור לו.`,
          };
        }

        // Tier 2: short notice, a person decides.
        await updateConversation({
          status: 'escalated',
          isStaffCalled: true,
          staffCallReason: 'cancel_request',
        });
        await notifyStaff(
          `בקשת ביטול תור [דחוף: התראה קצרה - פחות מ-${cutoffHours} שעות!]`,
          `לקוח מבקש לבטל תור מאושר בהתראה קצרה (${dateLabel}). ${depositSummary}.${details ? ` פירוט: ${details}` : ''}`,
          'warning',
          conversationLink(conversationId),
        );
        return {
          status: 'handoff',
          message: `הביטול הוא בהתראה קצרה (פחות מ-${cutoffHours} שעות לפני התור) ולכן הועבר להחלטת נציג הסטודיו בדשבורד.${depositPolicyLine} הודע ללקוח בנעימות שמכיוון שמדובר בהתראה קצרה, הפנייה הועברה לבדיקת נציג אנושי שיחזור אליו בהקדם — אל תגיד שהתור כבר בוטל בפועל!`,
        };
      },
    ),
  };
}
