import { ENGINE_TEMPLATES } from '../engine-templates.rules.js';

/** A value the server fills into a template: `{key}` in a wording staff write, `{{n}}` on Meta. */
export interface TemplateVariable {
  key: string;
  label: string;
  /** What Meta's reviewers see in its place, per language. */
  example: { he: string; en: string };
}

/**
 * The one description of every WhatsApp template the studio sends: what it is called, when it goes out, which step of
 * the customer's journey it belongs to (1 to 7, the pages of the app's bot settings; null for staff-only templates) and
 * the variables it is sent with, in the order the original numbers them. The chat's template picker, the bot settings
 * and the wordings staff send to Meta all read it, so a template has the same name and meaning on every screen.
 */
export interface TemplateInfo {
  label: string;
  /** When it is sent, in one line. */
  description: string;
  step: number | null;
  variables: TemplateVariable[];
}

const NAME: TemplateVariable = { key: 'name', label: 'שם הלקוח/ה', example: { he: 'דנה', en: 'Dana' } };
const DAY: TemplateVariable = { key: 'day', label: 'יום ותאריך', example: { he: 'חמישי 24.12', en: 'Thursday 24.12' } };
const TIME: TemplateVariable = { key: 'time', label: 'שעה', example: { he: '10:00', en: '10:00' } };
const ARTIST: TemplateVariable = { key: 'artist', label: 'שם המקעקע/ת', example: { he: 'מאיה', en: 'Maya' } };
const PREVIOUS_ARTIST: TemplateVariable = { key: 'previousArtist', label: 'שם המקעקע/ת הקודם/ת', example: { he: 'דור', en: 'Dor' } };
const PRICE_RANGE: TemplateVariable = { key: 'price', label: 'טווח המחיר', example: { he: '800-1200 ₪', en: '800-1200 ₪' } };
const SESSION_LENGTH: TemplateVariable = { key: 'length', label: 'משך הסשן', example: { he: '3 שעות', en: '3 hours' } };
const HOURS_LEFT: TemplateVariable = { key: 'hoursLeft', label: 'שעות עד שהשריון פג', example: { he: '36', en: '36' } };
const REVIEW_LINK: TemplateVariable = {
  key: 'link',
  label: 'קישור לביקורת בגוגל',
  example: { he: 'https://g.page/r/example/review', en: 'https://g.page/r/example/review' },
};
const UPDATE: TemplateVariable = {
  key: 'text',
  label: 'תוכן העדכון',
  example: { he: 'הסטודיו סגור ביום שישי הקרוב', en: 'The studio is closed this Friday' },
};

export const TEMPLATE_CATALOG: Record<string, TemplateInfo> = {
  [ENGINE_TEMPLATES.nudge]: {
    label: 'תזכורת אחרי שקט',
    description: 'כשהלקוח לא ענה בזמן שנקבע.',
    step: 1,
    variables: [NAME],
  },
  [ENGINE_TEMPLATES.waitlistOffer]: {
    label: 'הצעת מועד מרשימת ההמתנה',
    description: 'כשהתפנה מועד שמתאים לבקשה.',
    step: 2,
    variables: [NAME, DAY, TIME],
  },
  [ENGINE_TEMPLATES.waitlistRemoved]: {
    label: 'יצא מרשימת ההמתנה',
    description: 'אחרי שתי הצעות שלא נענו.',
    step: 2,
    variables: [NAME],
  },
  [ENGINE_TEMPLATES.waitlistExpired]: {
    label: 'ההמתנה נגמרה',
    description: 'כשתקופת ההמתנה עברה בלי מועד.',
    step: 2,
    variables: [NAME],
  },
  [ENGINE_TEMPLATES.estimate]: {
    label: 'הערכת המקעקע',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 1,
    variables: [NAME, ARTIST, PRICE_RANGE, SESSION_LENGTH],
  },
  [ENGINE_TEMPLATES.holdReminder]: {
    label: 'תזכורת לשריון',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 3,
    variables: [NAME, DAY, TIME, HOURS_LEFT],
  },
  [ENGINE_TEMPLATES.holdExpired]: {
    label: 'השריון פג',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 3,
    variables: [NAME, DAY],
  },
  [ENGINE_TEMPLATES.booked]: {
    label: 'התור נקבע',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 5,
    variables: [NAME, DAY, TIME, ARTIST],
  },
  [ENGINE_TEMPLATES.moved]: {
    label: 'התור הוזז',
    description: 'כשהצוות מזיז את התור, אחרי 24 שעות שקט.',
    step: 5,
    variables: [NAME, DAY, TIME, ARTIST],
  },
  [ENGINE_TEMPLATES.artistChanged]: {
    label: 'המקעקע הוחלף',
    description: 'כשהתור עובר למקעקע אחר, אחרי 24 שעות שקט. שואלת אם זה בסדר.',
    step: 5,
    variables: [NAME, ARTIST, PREVIOUS_ARTIST, DAY, TIME],
  },
  [ENGINE_TEMPLATES.reminder3d]: {
    label: 'תזכורת, 3 ימים לפני',
    description: 'ב-10:00, שלושה ימים לפני התור.',
    step: 5,
    variables: [NAME, DAY, TIME, ARTIST],
  },
  [ENGINE_TEMPLATES.reminder1d]: {
    label: 'תזכורת, יום לפני',
    description: 'ב-10:00, יום לפני התור.',
    step: 5,
    variables: [NAME, TIME, ARTIST],
  },
  [ENGINE_TEMPLATES.nextSession]: {
    label: 'בדיקת החלמה',
    description: 'בסוף ההחלמה, כשיש עוד סשן בפרויקט.',
    step: 7,
    variables: [NAME],
  },
  [ENGINE_TEMPLATES.review]: {
    label: 'בקשת ביקורת',
    description: 'שלושה ימים אחרי הסשן האחרון.',
    step: 7,
    variables: [NAME, REVIEW_LINK],
  },
  // Templates the bot does not send itself; staff may still pick them from the chat.
  healing_check: {
    label: 'בדיקת החלמה',
    description: 'בסוף תקופת ההחלמה אחרי סשן.',
    step: null,
    variables: [NAME],
  },
  nps_request: {
    label: 'שאלת משוב (1–10)',
    description: 'בסוף הפרויקט, כשהסטודיו שואל קודם על דירוג.',
    step: null,
    variables: [NAME],
  },
  consultation_followup: {
    label: 'מעקב אחרי פגישת ייעוץ',
    description: 'כמה ימים אחרי ייעוץ, כשלא נקבע קעקוע.',
    step: null,
    variables: [NAME],
  },
  general_update: {
    label: 'עדכון כללי / יצירת קשר',
    description: 'פתיחה מחודשת של חלון ההודעות מול הלקוח/ה.',
    step: null,
    variables: [NAME, UPDATE],
  },
  // BC-087: staff have the answer to a parked question after WhatsApp's 24 hours; the customer writes back to get it.
  staff_answer_ready: {
    label: 'יש תשובה לשאלה',
    description: 'כשהצוות ענה על שאלה ממתינה אחרי שחלון 24 השעות נסגר.',
    step: null,
    variables: [NAME],
  },
  health_declaration_notice: {
    label: 'קישור להצהרת בריאות',
    description: 'הודעת תבנית עם קישור למילוי הצהרת בריאות דיגיטלית.',
    step: null,
    variables: [NAME],
  },
};

/** The templates the bot engine sends, by their name on Meta: the ones the bot settings list. */
export const ENGINE_TEMPLATE_NAMES: string[] = Object.values(ENGINE_TEMPLATES);
