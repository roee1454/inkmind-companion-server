import { z } from 'zod';
import { Prisma } from '../../../../generated/prisma/client.js';
import { minutesToTime } from '../../../../platform/common/time/date-utils.js';
import { stateAfterCancellation } from '../../../../domain/conversations/state/after-cancellation.rules.js';
import { conversationLink } from '../../../../domain/notifications/notifications.rules.js';
import {
  BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION,
  depositStaffSummary,
} from '../../../../domain/settings/policy/cancellation-policy.rules.js';
import type { ToolFactoryContext } from '../bot-tool.tools.js';
import {
  cancellationConfirmed,
  parsePendingAction,
} from './pending-action.rules.js';

export function buildCancellationTools(ctx: ToolFactoryContext) {
  const {
    conversationId,
    customerId,
    escalate,
    transitionState,
    notifyStaff,
    botTool,
    services,
  } = ctx;
  const { active: appointmentService } = services;

  /**
   * Moves the conversation only if it was about the cancelled appointment: a customer booking another
   * piece keeps that flow when an older appointment is cancelled, and a joint booking keeps the other hold's.
   */
  async function moveAfterCancellation(
    cancelled: { status: 'pending' | 'confirmed'; projectId: string },
    reason: string,
  ): Promise<void> {
    const others = await appointmentService.activeAppointments(customerId);
    const project = await services.studio.project(cancelled.projectId);
    const next = stateAfterCancellation({
      state: ctx.conversationState,
      cancelled: cancelled.status,
      otherUpcoming: others.length,
      otherPending: others.filter((a) => a.status === 'pending').length,
      projectInProgress: project?.stage === 'in_progress',
    });
    if (next)
      await transitionState(next, {
        reason,
        extra: {
          tattooInfo: Prisma.DbNull,
          // Between sessions the conversation stays on the piece, so the next session joins it.
          ...(next === 'PROJECT_IN_PROGRESS'
            ? { activeProjectId: cancelled.projectId }
            : {}),
        },
      });
  }

  type Active = Awaited<
    ReturnType<typeof appointmentService.activeAppointments>
  >[number];
  const describe = (a: Active) => {
    const typeLabel = a.kind === 'consultation' ? 'פגישת סקיצה' : 'קעקוע';
    const staffName = a.staff?.name || 'המקעקע';
    return `${typeLabel} בתאריך ${a.startTime.toLocaleDateString('he-IL')} בשעה ${minutesToTime(a.startTime.getHours() * 60 + a.startTime.getMinutes())} אצל ${staffName}`;
  };
  const summaryOf = (appointments: Active[]) =>
    appointments
      .map((a, idx) => `${idx + 1}. [מזהה: ${a.id}] ${describe(a)}`)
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
        const active = await appointmentService.activeAppointments(customerId);
        if (active.length === 0) {
          return {
            status: 'error',
            message:
              'לא נמצא ללקוח תור עתידי שאפשר להזיז. אם הלקוח רוצה לקבוע תור חדש, זה תהליך תיאום רגיל.',
          };
        }
        const appointment = appointmentId?.trim()
          ? active.find((a) => a.id === appointmentId.trim())
          : active.length === 1
            ? active[0]
            : undefined;
        if (!appointment && !appointmentId?.trim()) {
          return {
            status: 'clarification_needed',
            message: `ללקוח יש מספר תורים עתידיים פעילים:\n${summaryOf(active)}\n\nשאל/י את הלקוח לאיזה מהתורים הכוונה כדי שנוכל להעביר את הבקשה המדויקת לצוות.`,
          };
        }
        if (!appointment) {
          return {
            status: 'error',
            message: 'לא נמצא תור פעיל התואם את המזהה שנמסר.',
          };
        }
        await escalate(
          'reschedule_request',
          undefined,
          details,
          appointment.id,
        );
        await notifyStaff(
          'בקשת שינוי מועד',
          `${describe(appointment)}${appointment.tattooDescription ? ` (${appointment.tattooDescription})` : ''}. ${details}`,
        );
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
        customerConfirmed: z
          .boolean()
          .optional()
          .describe(
            'true רק אחרי ששאלת את הלקוח "בטוח שאתה רוצה לבטל?" והוא ענה בהודעה חדשה שכן. הכלי בודק את זה בעצמו.',
          ),
      }),
      async ({ appointmentId, details, customerConfirmed }) => {
        const active = await appointmentService.activeAppointments(customerId);
        if (active.length === 0) {
          return {
            status: 'error',
            message:
              'לא נמצא תור פעיל לביטול עבור הלקוח הזה. שאל/י לפרטים נוספים, או קרא/י ל-call_staff עם unhandled_query אם עדיין לא ברור.',
          };
        }

        // Multi-appointment disambiguation.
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

        // Case 1: a pending hold is released at once, without the cutoff lockout.
        if (appointment.status === 'pending') {
          await appointmentService.cancel(appointment);
          await notifyStaff(
            'החזקה זמנית שוחררה לבקשת הלקוח',
            `הלקוח ביטל החזקה זמנית שטרם אושרה סופית.${details ? ` פירוט: ${details}` : ''}`,
            'info',
          );
          await moveAfterCancellation(
            { status: 'pending', projectId: appointment.projectId },
            'request_cancel_pending_hold',
          );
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
          appointment.depositPaid && (appointment.depositAmount ?? 0) > 0;
        const depositPolicyLine = hasPaidDeposit
          ? BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION
          : '';
        const depositSummary = depositStaffSummary(
          hasPaidDeposit ? (appointment.depositAmount ?? 0) : null,
          hoursUntil,
        );
        const dateLabel = appointment.startTime.toLocaleDateString('he-IL');

        // Tier 1: enough notice, the customer may cancel on their own, once they have confirmed it.
        if (hoursUntil >= cutoffHours) {
          const confirmed =
            customerConfirmed === true &&
            cancellationConfirmed({
              pending: parsePendingAction(
                (await services.conversations.conversation(conversationId))
                  .pendingAction,
              ),
              appointmentId: appointment.id,
              lastInboundAt:
                await services.conversations.lastInboundAt(conversationId),
              now: new Date(),
            });
          if (!confirmed) {
            await ctx.setPendingAction({
              kind: 'cancel_appointment',
              appointmentId: appointment.id,
              askedAt: new Date().toISOString(),
            });
            return {
              status: 'confirmation_needed',
              message: `לא בוטל עדיין. שאל/י את הלקוח במפורש: "רק לוודא, לבטל את התור ב-${dateLabel}?" וחכה לתשובה שלו. אל תבטל/י לפני שהלקוח עונה בהודעה חדשה, וגם אז קרא/י שוב ל-request_cancel עם customerConfirmed: true. אם הלקוח עונה שלא, אל תקרא/י שוב לכלי.`,
            };
          }
          await ctx.setPendingAction(null);
          await appointmentService.cancel(appointment);
          await notifyStaff(
            'תור בוטל עצמאית על ידי הלקוח',
            `הלקוח ביטל תור מאושר (${dateLabel}) מעל ${cutoffHours} שעות מראש. ${depositSummary}.${details ? ` פירוט: ${details}` : ''}`,
            'info',
            conversationLink(conversationId),
          );
          await moveAfterCancellation(
            { status: 'confirmed', projectId: appointment.projectId },
            'request_cancel_autonomous_confirmed',
          );
          return {
            status: 'success',
            message: `התור בוטל בהצלחה במערכת וביומן.${depositPolicyLine} הודע ללקוח שהתור בוטל ושאם ירצה לקבוע מועד חדש נשמח לעזור לו.`,
          };
        }

        // Tier 2: short notice, a person decides.
        await escalate('cancel_request', undefined, details, appointment.id);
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
