import { APICallError } from 'ai';
import { Prisma } from '../../generated/prisma/client.js';
import { WhatsAppApiError } from '../../integrations/whatsapp/whatsapp.client.js';

/**
 * Classified escalation (FLOW-10): tells staff whether a bot turn failed because of a model outage, a
 * WhatsApp send failure or a database error, instead of one generic reason to dig through logs for.
 */
export function classifyBotTurnError(error: unknown): {
  reason: string;
  title: string;
} {
  if (error instanceof WhatsAppApiError) {
    return {
      reason: 'system_whatsapp_error',
      title: 'שליחת וואטסאפ נכשלה בתור הבוט',
    };
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientUnknownRequestError
  ) {
    return {
      reason: 'system_database_error',
      title: 'שגיאת בסיס נתונים בתור הבוט',
    };
  }
  if (APICallError.isInstance(error)) {
    return { reason: 'system_model_error', title: 'קריאת מודל ה-AI נכשלה' };
  }
  return { reason: 'unhandled_query', title: 'הבוט לא הצליח להשיב' };
}
