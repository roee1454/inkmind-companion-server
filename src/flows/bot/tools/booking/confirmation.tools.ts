import { z } from 'zod';
import { toYmd } from '../../../../platform/common/time/date-utils.js';
import { attribution } from '../../../../platform/history/attribution.js';
import { canTransition } from '../../../../domain/conversations/state/state.rules.js';
import { DETERMINISTIC_TEMPLATES } from '../../../../domain/whatsapp/customer-text.rules.js';
import { isHoldReadyToConfirm } from '../../generation/fact-guards.rules.js';
import {
  sendDeterministicMessage,
  type ToolFactoryContext,
} from '../bot-tool.tools.js';

export function buildBookingConfirmationTools(ctx: ToolFactoryContext) {
  const { customerId, transitionState, botTool, services } = ctx;
  const { active, writer } = services;

  return {
    confirm_booking_final: botTool(
      'נועל את התור סופית (status confirmed) לאחר שהלקוח אישר בפירוש את כל פרטי ההזמנה (תאריך, שעה, מחיר, מקדמה) בהודעת האישור האחרונה. אין לקרוא לכלי זה אם הלקוח מבקש לשנות משהו — במקרה כזה השתמשו ב-call_staff.',
      z.object({}),
      async () => {
        const appointment = await active.forBot(customerId);
        if (!appointment || appointment.status !== 'pending') {
          return {
            status: 'error',
            message:
              'לא נמצא תור במצב ממתין (pending) לאישור. קראו ל-call_staff עם unhandled_query.',
          };
        }
        if (!isHoldReadyToConfirm(appointment)) {
          return {
            status: 'error',
            message:
              'לא ניתן לאשר את התור סופית עדיין — יש להמתין לאישור קבלת המקדמה על ידי צוות הסטודיו.',
          };
        }
        // Checked before locking the appointment, so a refused move does not leave it confirmed behind a
        // conversation that still thinks it is being booked.
        if (
          !canTransition(ctx.conversationState, 'AWAITING_APPOINTMENT', 'bot')
        ) {
          return {
            status: 'error',
            message:
              "השיחה לא בשלב אישור ההזמנה. קרא/י ל-'call_staff' עם unhandled_query.",
          };
        }
        // The appointment and the conversation move together or not at all.
        await ctx.inTransaction(async (tx) => {
          await writer.update(
            tx,
            appointment.id,
            { status: 'confirmed', slotConfirmed: true },
            attribution('bot', 'confirm_booking_final'),
          );
          await transitionState(
            'AWAITING_APPOINTMENT',
            { reason: 'confirm_booking_final' },
            tx,
          );
        });
        await writer.announceChanged(appointment.id);

        const startDate = appointment.startTime;
        const text = DETERMINISTIC_TEMPLATES.bookingConfirmed({
          artistName: appointment.staff?.name || 'צוות הסטודיו',
          dateYmd: toYmd(startDate),
          timeSlot: `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`,
        });
        await sendDeterministicMessage(ctx, text);
        return {
          status: 'success',
          message: 'התור ננעל סופית! אשר/י זאת בחום ובהתלהבות ללקוח.',
        };
      },
    ),
  };
}
