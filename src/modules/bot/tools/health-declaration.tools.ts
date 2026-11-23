import { HEALTH_FORM_MISSING_FOR_BOT } from '../../settings/studio-copy.js';
import { z } from 'zod';
import { DETERMINISTIC_TEMPLATES } from '../../../integrations/ai/engine/deterministic-templates.js';
import { sendDeterministicMessage } from './deterministic-send.js';
import type { ToolFactoryContext } from './tool-context.js';

/** 3h: enough to stop every "אוקיי" or photo re-triggering a resend. */
const RESEND_COOLDOWN_MS = 3 * 60 * 60 * 1000;

export function buildHealthDeclarationTools(ctx: ToolFactoryContext) {
  const { conversationId, waClient, customerPhone, botTool, services } = ctx;
  return {
    send_health_declaration_notice: botTool(
      'שולח ללקוח הודעת תבנית עם קישור למילוי הצהרת בריאות. קרא לכלי הזה בלבד כשצריך למסור ללקוח את הקישור או להסביר את שלב הצהרת הבריאות — אל תכתוב את הקישור או את ההסבר בעצמך בטקסט חופשי.',
      z.object({}),
      async () => {
        if (!waClient || !customerPhone) {
          return {
            status: 'error',
            message:
              'לא ניתן לשלוח תבנית כרגע — הסבר ללקוח שהצוות ישלח את הקישור בהקדם.',
          };
        }
        const lastSent = await services.prisma.message.findFirst({
          where: {
            conversationId,
            direction: 'outbound',
            OR: [{ type: 'template' }, { body: { contains: 'הצהרת בריאות' } }],
          },
          orderBy: { timestamp: 'desc' },
        });
        if (
          lastSent &&
          Date.now() - lastSent.timestamp.getTime() < RESEND_COOLDOWN_MS
        ) {
          return {
            status: 'skipped',
            message:
              'ההודעה כבר נשלחה ללקוח לאחרונה. אל תשלח שוב ואל תסביר את הקישור בעצמך — אם הלקוח מתעקש, הצע לקרוא ל-call_staff.',
          };
        }
        const healthFormUrl =
          ctx.runtimeConfig?.healthDeclaration.formUrl?.trim() || '';
        if (!healthFormUrl) {
          return {
            status: 'error',
            message: HEALTH_FORM_MISSING_FOR_BOT,
          };
        }
        const { sent } = await sendDeterministicMessage(
          ctx,
          DETERMINISTIC_TEMPLATES.healthDeclarationNotice({
            formUrl: healthFormUrl,
          }),
        );
        return {
          status: 'success',
          message: sent
            ? 'תבנית הצהרת הבריאות נשלחה ללקוח בוואטסאפ. אל תסביר או תחזור על תוכנה — המשך/י ישירות בשיחה.'
            : 'לא ניתן לשלוח את ההודעה כרגע — הסבר ללקוח שהצוות ישלח את הקישור בהקדם.',
        };
      },
    ),
  };
}
