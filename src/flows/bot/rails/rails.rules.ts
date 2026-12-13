import type { Message } from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import {
  DETERMINISTIC_TEMPLATES,
  type CustomerLanguage,
} from '../../../domain/whatsapp/customer-text.rules.js';
import { detectMedicalRisk } from '../turn/safety.rules.js';
import { BIG_PIECE_LABELS, detectBigPiece } from './big-piece.rules.js';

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

/** What the customer wrote since the bot last spoke: the burst this turn answers. */
export function unansweredInbound(
  messages: readonly Pick<Message, 'direction' | 'type' | 'body'>[],
): Array<Pick<Message, 'direction' | 'type' | 'body'>> {
  const lastOutbound = messages.findLastIndex((m) => m.direction !== 'inbound');
  return messages
    .slice(lastOutbound + 1)
    .filter((m) => m.direction === 'inbound');
}

const MEDIA_TYPES: ReadonlySet<string> = new Set(['image', 'document']);

export function evaluateRail(input: {
  state: ConversationState;
  messages: readonly Pick<Message, 'direction' | 'type' | 'body'>[];
}): Rail | null {
  const burst = unansweredInbound(input.messages);
  const text = burst
    .filter((m) => m.type === 'text')
    .map((m) => m.body ?? '')
    .join('\n');
  const latestText = burst.filter((m) => m.type === 'text').at(-1)?.body;

  if (latestText && detectMedicalRisk(latestText)) {
    return {
      kind: 'medical',
      reason: 'consultation_alert',
      title: 'סימנים אפשריים לזיהום או תגובה בקעקוע',
      details: `הלקוח כתב: "${latestText.slice(0, 500)}". נשלחה לו הודעה שמפנה לרופא. נדרשת התייחסות של הצוות.`,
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

  if (INTAKE_STATES.has(input.state) && text) {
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

/** Patterns of a bot reply that decides the fate of a deposit; only staff decide that. */
const DEPOSIT_VERDICT = new RegExp(
  [
    'המקדמה\\s+(?:לא\\s+)?(?:תוחזר|מוחזרת|חולטה|נשרפת|אובדת|תאבד)',
    'המקדמה\\s+(?:שלך\\s+)?(?:לא\\s+ניתנת\\s+להחזר|ניתנת\\s+להחזר)',
    'תקבל\\s+(?:ממני\\s+)?(?:את\\s+)?(?:ה)?החזר',
    'תקבל(?:י)?\\s+את\\s+המקדמה\\s+בחזרה',
    'הפסדת\\s+את\\s+המקדמה',
    'deposit\\s+(?:will\\s+(?:not\\s+)?be|is\\s+(?:not\\s+)?)\\s*refund',
  ].join('|'),
  'i',
);

export function claimsDepositVerdict(reply: string): boolean {
  return DEPOSIT_VERDICT.test(reply);
}
