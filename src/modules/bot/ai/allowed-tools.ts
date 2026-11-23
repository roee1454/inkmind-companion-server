import { isDepositSettled } from '../../../common/domain/deposit.js';
import { ConversationState } from '../../../generated/prisma/enums.js';

/**
 * What the bot knows about the customer's appointments when it chooses its tools. A conversation state can
 * be wrong (a bug, a manual edit, a partial failure), and the bot must still never offer to cancel an
 * appointment that does not exist or confirm a hold whose deposit was not verified.
 */
export interface UpcomingAppointmentFact {
  status: 'pending' | 'confirmed';
  /** No deposit is due, or it was received. */
  depositSettled: boolean;
}

export interface ConversationFacts {
  /** The customer's pending and confirmed appointments that haven't passed yet. */
  upcoming: UpcomingAppointmentFact[];
}

/** What the facts read of an appointment; `depositPaid` comes from the payments ledger. */
export interface AppointmentFields {
  readonly status: string;
  readonly depositAmount?: number | null;
  readonly depositPaid?: boolean;
}

export function toConversationFacts(
  activeAppointments: readonly AppointmentFields[],
): ConversationFacts {
  return {
    upcoming: activeAppointments
      .filter((a) => a.status === 'pending' || a.status === 'confirmed')
      .map((a) => ({
        status: a.status as 'pending' | 'confirmed',
        depositSettled: isDepositSettled(a),
      })),
  };
}

const hasUpcoming = (f: ConversationFacts) => f.upcoming.length > 0;
const hasConfirmed = (f: ConversationFacts) =>
  f.upcoming.some((a) => a.status === 'confirmed');
/** A hold the customer can confirm themselves: still pending, with its deposit settled. */
const hasHoldReadyToConfirm = (f: ConversationFacts) =>
  f.upcoming.some((a) => a.status === 'pending' && a.depositSettled);

interface ToolAccess {
  /** The dialogue states in which the tool fits. */
  states: readonly ConversationState[];
  /** A fact the tool needs on top of the state. */
  requires?: (facts: ConversationFacts) => boolean;
  /** Still offered once the bot has called staff in this turn (no booking is changed by it). */
  safeWhenEscalated?: true;
  /** What the system prompt tells the model about the tool, next to the tool's own description. */
  explanation: string;
}

const ANY_STATE = Object.values(ConversationState);
/** The resting states offer the appointment tools too, for an appointment staff booked by hand. */
const RESTING_STATES: readonly ConversationState[] = [
  'NEW',
  'AWAITING_APPOINTMENT',
  'PROJECT_IN_PROGRESS',
  'COMPLETED',
];

/** Every bot tool with where it may be used. The only place that says so. */
export const BOT_TOOL_ACCESS: Record<string, ToolAccess> = {
  start_booking: {
    states: RESTING_STATES,
    explanation:
      "- 'start_booking': קרא לכלי כאשר הלקוח מביע רצון לתאם תור. scope: 'new_project' לקעקוע חדש, 'next_session' לסשן הבא של קעקוע שבאמצע עבודה, 'touch_up' לטאץ'-אפ.",
  },
  request_reschedule: {
    states: RESTING_STATES,
    requires: hasUpcoming,
    explanation:
      "- 'request_reschedule': בירור המועד המועדף תחילה, ואז העברת הבקשה לצוות.",
  },
  request_cancel: {
    states: [
      'NEW',
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_PAYMENT',
      'AWAITING_APPOINTMENT',
      'PROJECT_IN_PROGRESS',
      'COMPLETED',
    ],
    requires: hasUpcoming,
    explanation: "- 'request_cancel': העברת בקשת ביטול תור לצוות.",
  },
  flag_earlier_preference: {
    states: RESTING_STATES,
    requires: hasConfirmed,
    explanation:
      "- 'flag_earlier_preference': רישום רצון להקדים תור קיים ברשימת ההמתנה למשבצת מוקדמת.",
  },
  answer_faq: {
    states: ANY_STATE,
    safeWhenEscalated: true,
    explanation:
      "- 'answer_faq': מענה לשאלות כלליות (שעות, מיקום, מדיניות, כאב, טיפול, תשלום). בשאלות מחיר לקעקוע — הסבר שאין מחיר מדויק מראש והמשך בתיאום.",
  },
  suggest_artists: {
    states: [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'AWAITING_APPOINTMENT',
      'COMPLETED',
    ],
    safeWhenEscalated: true,
    explanation:
      "- 'suggest_artists': מציג את אמני הסטודיו בהודעה מרוכזת עם שמותיהם, תחום התמחותם התמציתי (לפי ה-bio) וקישור לתיק העבודות, כדי שהלקוח יוכל לבחור או להתרשם.",
  },
  check_availability: {
    states: [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'WAITLIST',
      'AWAITING_APPOINTMENT',
      'PROJECT_IN_PROGRESS',
      'COMPLETED',
    ],
    safeWhenEscalated: true,
    explanation:
      "- 'check_availability': בדוק זמינות אמיתית ביומן לפני שאתה מציע או מסכם מועד. מחזיר חלופות פנויות אם המשבצת תפוסה.",
  },
  get_available_slots: {
    states: [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'WAITLIST',
      'AWAITING_APPOINTMENT',
      'PROJECT_IN_PROGRESS',
      'COMPLETED',
    ],
    safeWhenEscalated: true,
    explanation:
      "- 'get_available_slots': מחזיר שעות התחלה פנויות של אמן. הצע ללקוח 2-3 שעות התחלה בדידות, ללא טווח רציף.",
  },
  resolve_date: {
    states: [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'WAITLIST',
      'AWAITING_APPOINTMENT',
      'PROJECT_IN_PROGRESS',
      'COMPLETED',
    ],
    safeWhenEscalated: true,
    explanation:
      "- 'resolve_date': ממיר כל ביטוי תאריך ('ראשון הבא', 'עוד שבועיים', 'סופ״ש', '26.7') לתאריך מדויק. השתמש בו לכל ביטוי שאינו 'היום' או 'מחר'. אם מחזיר ambiguous — שאל שאלה מבהירה.",
  },
  call_staff: {
    states: ANY_STATE,
    explanation:
      "- 'call_staff': מיועד לטיפול אנושי חיוני (אימות תשלום עם receipt_verification, סוגיות גיל/בריאות מיוחדות, תלונות, או חריגים). אין לפנות לצוות לתיאום תור רגיל או לבדיקת זמינות שגרתית.",
  },
  send_message: {
    states: ANY_STATE,
    safeWhenEscalated: true,
    explanation: "- 'send_message': לשליחת הודעות וואטסאפ מרובות במידת הצורך.",
  },
  choose_booking_track: {
    states: ['WANTS_TO_BOOK'],
    explanation:
      "- 'choose_booking_track': קרא לכלי כשהלקוח בוחר מסלול (סקיצה או סשן ישיר), או כשהוא מוסר פרטים על מועד או רעיון, כדי להעביר את השיחה לשלב איסוף הפרטים (COLLECTING_INFO).",
  },
  collect_tattoo_info: {
    states: ['WANTS_TO_BOOK', 'COLLECTING_INFO', 'WAITLIST'],
    explanation:
      "- 'collect_tattoo_info': קרא לכלי לאחר שהצגת סיכום מלא וקיבלת אישור מפורש מהלקוח על הפרטים. העבר type: 'sketch' לפגישת סקיצה (עד שעה) או type: 'tattoo' לקעקוע ישיר.",
  },
  join_waitlist: {
    states: ['WANTS_TO_BOOK', 'COLLECTING_INFO'],
    explanation:
      "- 'join_waitlist': רושם את הלקוח לרשימת ההמתנה ומעביר את השיחה ל-WAITLIST כשאין מועדים פנויים ביומן או לבקשת הלקוח.",
  },
  send_health_declaration_notice: {
    states: ['AWAIT_HEALTH_NOTICE'],
    explanation:
      "- 'send_health_declaration_notice': שולח תבנית וואטסאפ מאושרת עם קישור להצהרת בריאות. קרא לכלי הזה בלבד כשצריך למסור ללקוח את הקישור או להסביר את שלב הצהרת הבריאות — לעולם אל תכתוב את הקישור או את ההסבר בעצמך.",
  },
  confirm_booking_final: {
    states: ['AWAIT_FINAL_CONFIRMATION'],
    requires: hasHoldReadyToConfirm,
    explanation:
      "- 'confirm_booking_final': קרא לכלי אחרי שהלקוח אישר את הסיכום הסופי שנמסר לו.",
  },
  record_nps_score: {
    states: ['AWAIT_NPS_SCORE'],
    explanation: "- 'record_nps_score': רישום ציון 1-10 שנמסר מהלקוח.",
  },
};

/** The tools that fit the dialogue state, whatever the facts. */
export function toolsInState(state: ConversationState): string[] {
  return Object.entries(BOT_TOOL_ACCESS)
    .filter(([, access]) => access.states.includes(state))
    .map(([name]) => name);
}

/** The tools the bot may use now: they fit the state, the facts allow them, and after a handoff only the safe ones remain. */
export function allowedTools(input: {
  state: ConversationState;
  facts: ConversationFacts;
  escalated: boolean;
}): string[] {
  return toolsInState(input.state).filter((name) => {
    const access = BOT_TOOL_ACCESS[name];
    if (!access) return false;
    if (input.escalated && !access.safeWhenEscalated) return false;
    return access.requires?.(input.facts) ?? true;
  });
}

/** The system prompt's guide to the tools of a state. */
export function toolsGuide(names: readonly string[]): string {
  return names
    .map((n) => BOT_TOOL_ACCESS[n]?.explanation)
    .filter(Boolean)
    .join('\n');
}
