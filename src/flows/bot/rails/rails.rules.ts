import type { ConversationState } from '../../../generated/prisma/enums.js';
import {
  DETERMINISTIC_TEMPLATES,
  type CustomerLanguage,
} from '../../../domain/whatsapp/customer-text.rules.js';
import { detectMedicalRisk } from '../turn/safety.rules.js';
import { BIG_PIECE_LABELS, detectBigPiece } from './big-piece.rules.js';
import { burstText, customerBurst, type BurstMessage } from './burst.rules.js';

/**
 * A case the code answers itself, before the model: a fixed message to the customer and a handoff to
 * staff. The model never decides these, so a wrong turn of phrase or a lenient mood cannot give a price
 * for a sleeve, judge an infection or wave a receipt through.
 */
export interface Rail {
  kind: 'medical' | 'big_piece' | 'receipt';
  reason: string;
  title: string;
  details: string;
  text: (language: CustomerLanguage) => string;
}

/** The states in which a customer is still describing what they want, where a big piece must be stopped. */
const INTAKE_STATES: ReadonlySet<ConversationState> = new Set([
  'NEW',
  'WANTS_TO_BOOK',
  'COLLECTING_INFO',
]);

const MEDIA_TYPES: ReadonlySet<string> = new Set(['image', 'document']);

export function evaluateRail(input: {
  state: ConversationState;
  messages: readonly BurstMessage[];
  /** The message the last turn answered (`Conversation.lastProcessedMessageId`). */
  lastProcessedMessageId?: string | null;
  /** Staff handed the conversation back this booking session (`bigPieceClearedByStaff`). */
  bigPieceCleared?: boolean;
}): Rail | null {
  const burst = customerBurst(input.messages, input.lastProcessedMessageId);
  const text = burstText(burst);

  if (text && detectMedicalRisk(text)) {
    return {
      kind: 'medical',
      reason: 'consultation_alert',
      title: 'סימנים אפשריים לזיהום או תגובה בקעקוע',
      details: `הלקוח כתב: "${text.slice(0, 500)}". נשלחה לו הודעה שמפנה לרופא. נדרשת התייחסות של הצוות.`,
      text: DETERMINISTIC_TEMPLATES.medicalAdvice,
    };
  }

  if (
    input.state === 'AWAIT_PAYMENT' &&
    burst.some((m) => MEDIA_TYPES.has(m.type))
  ) {
    return {
      kind: 'receipt',
      reason: 'receipt_verification',
      title: 'הלקוח שלח אישור תשלום',
      details: 'הלקוח שלח תמונה או מסמך בזמן ההמתנה למקדמה. יש לאמת את התשלום.',
      text: DETERMINISTIC_TEMPLATES.receiptReceived,
    };
  }

  if (INTAKE_STATES.has(input.state) && text && !input.bigPieceCleared) {
    const kind = detectBigPiece(text);
    if (kind) {
      return {
        kind: 'big_piece',
        reason: 'consultation_alert',
        title: `בקשה שדורשת ייעוץ: ${BIG_PIECE_LABELS[kind]}`,
        details: `הלקוח כתב: "${text.slice(0, 500)}". הבוט לא נותן מחיר ולא קובע סשן לעבודה כזאת. נשלחה לו הודעה שהצוות יחזור לתאם פגישת ייעוץ.`,
        text: DETERMINISTIC_TEMPLATES.consultationRequired,
      };
    }
  }
  return null;
}
