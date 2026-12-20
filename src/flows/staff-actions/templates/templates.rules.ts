import { ENGINE_TEMPLATES } from '../../../domain/whatsapp/engine-templates.rules.js';

/**
 * The one description of every WhatsApp template the studio sends: what it is called, when it goes out, which step of
 * the customer's journey it belongs to (1 to 7, the pages of the app's bot settings; null for staff-only templates) and
 * what each `{{n}}` stands for. The chat's template picker and the bot settings both read it through
 * `GET /v1/whatsapp/templates`, so a template has the same name and meaning on every screen.
 */
export interface TemplateInfo {
  label: string;
  /** When it is sent, in one line. */
  description: string;
  step: number | null;
  paramLabels: string[];
}

const CUSTOMER = 'שם הלקוח/ה';
const DAY = 'יום ותאריך';

export const TEMPLATE_CATALOG: Record<string, TemplateInfo> = {
  [ENGINE_TEMPLATES.nudge]: {
    label: 'תזכורת אחרי שקט',
    description: 'כשהלקוח לא ענה בזמן שנקבע.',
    step: 1,
    paramLabels: [CUSTOMER],
  },
  [ENGINE_TEMPLATES.waitlistOffer]: {
    label: 'הצעת מועד מרשימת ההמתנה',
    description: 'כשהתפנה מועד שמתאים לבקשה.',
    step: 2,
    paramLabels: [CUSTOMER, DAY, 'שעה'],
  },
  [ENGINE_TEMPLATES.waitlistRemoved]: {
    label: 'יצא מרשימת ההמתנה',
    description: 'אחרי שתי הצעות שלא נענו.',
    step: 2,
    paramLabels: [CUSTOMER],
  },
  [ENGINE_TEMPLATES.waitlistExpired]: {
    label: 'ההמתנה נגמרה',
    description: 'כשתקופת ההמתנה עברה בלי מועד.',
    step: 2,
    paramLabels: [CUSTOMER],
  },
  [ENGINE_TEMPLATES.holdReminder]: {
    label: 'תזכורת לשריון',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 3,
    paramLabels: [CUSTOMER, DAY, 'שעה', 'שעות עד שהשריון פג'],
  },
  [ENGINE_TEMPLATES.holdExpired]: {
    label: 'השריון פג',
    description: 'במקום ההודעה הקבועה, אחרי 24 שעות שקט.',
    step: 3,
    paramLabels: [CUSTOMER, DAY],
  },
  [ENGINE_TEMPLATES.reminder3d]: {
    label: 'תזכורת, 3 ימים לפני',
    description: 'ב-10:00, שלושה ימים לפני התור.',
    step: 5,
    paramLabels: [CUSTOMER, DAY, 'שעה', 'שם המקעקע/ת'],
  },
  [ENGINE_TEMPLATES.reminder1d]: {
    label: 'תזכורת, יום לפני',
    description: 'ב-10:00, יום לפני התור.',
    step: 5,
    paramLabels: [CUSTOMER, 'שעה', 'שם המקעקע/ת'],
  },
  [ENGINE_TEMPLATES.nextSession]: {
    label: 'בדיקת החלמה',
    description: 'בסוף ההחלמה, כשיש עוד סשן בפרויקט.',
    step: 7,
    paramLabels: [CUSTOMER],
  },
  [ENGINE_TEMPLATES.review]: {
    label: 'בקשת ביקורת',
    description: 'שלושה ימים אחרי הסשן האחרון.',
    step: 7,
    paramLabels: [CUSTOMER, 'קישור לביקורת בגוגל'],
  },
  // Templates the bot does not send itself; staff may still pick them from the chat.
  healing_check: {
    label: 'בדיקת החלמה',
    description: 'בסוף תקופת ההחלמה אחרי סשן.',
    step: null,
    paramLabels: [CUSTOMER],
  },
  nps_request: {
    label: 'שאלת משוב (1–10)',
    description: 'בסוף הפרויקט, כשהסטודיו שואל קודם על דירוג.',
    step: null,
    paramLabels: [CUSTOMER],
  },
  consultation_followup: {
    label: 'מעקב אחרי פגישת ייעוץ',
    description: 'כמה ימים אחרי ייעוץ, כשלא נקבע קעקוע.',
    step: null,
    paramLabels: [CUSTOMER],
  },
  general_update: {
    label: 'עדכון כללי / יצירת קשר',
    description: 'פתיחה מחודשת של חלון ההודעות מול הלקוח/ה.',
    step: null,
    paramLabels: [CUSTOMER, 'תוכן העדכון'],
  },
  // BC-087: staff have the answer to a parked question after WhatsApp's 24 hours; the customer writes back to get it.
  staff_answer_ready: {
    label: 'יש תשובה לשאלה',
    description: 'כשהצוות ענה על שאלה ממתינה אחרי שחלון 24 השעות נסגר.',
    step: null,
    paramLabels: [CUSTOMER],
  },
  health_declaration_notice: {
    label: 'קישור להצהרת בריאות',
    description: 'הודעת תבנית עם קישור למילוי הצהרת בריאות דיגיטלית.',
    step: null,
    paramLabels: [CUSTOMER],
  },
};

/** The templates the bot engine sends, by their name on Meta: the ones the bot settings list. */
export const ENGINE_TEMPLATE_NAMES: string[] = Object.values(ENGINE_TEMPLATES);

export function parseTemplateParameters(
  templateName: string,
  bodyText: string,
  exampleBodyText?: string[],
): Array<{
  index: number;
  label: string;
  placeholder: string;
  example?: string;
}> {
  const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
  const uniqueIndexes = Array.from(
    new Set(matches.map((m) => parseInt(m.replace(/\D/g, ''), 10))),
  ).sort((a, b) => a - b);

  const knownMeta = TEMPLATE_CATALOG[templateName];

  return uniqueIndexes.map((idx, i) => {
    const label = knownMeta?.paramLabels[i] || `פרמטר {{${idx}}}`;
    const example = exampleBodyText?.[i];
    const placeholder = example ? `למשל: ${example}` : `ערך עבור {{${idx}}}`;
    return {
      index: idx,
      label,
      placeholder,
      example,
    };
  });
}

/** Names the bot no longer sends (reworded as Utility under new names, 2026-12-16); they still sit on the dev account. */
const RETIRED_TEMPLATES = new Set([
  'hold_expired',
  'waitlist_offer',
  'waitlist_removed',
  'waitlist_expired',
]);

/**
 * Determines whether a WhatsApp message template should be excluded from the CRM
 * (e.g. Meta default sample templates, hello_world, or templates with en_US language).
 */
export function shouldExcludeTemplate(template: {
  name?: string;
  language?: string;
}): boolean {
  const lang = (template.language || '').toLowerCase().trim().replace('-', '_');
  // Exclude en_US templates (Meta default sample templates created automatically)
  if (lang === 'en_us' || lang.includes('en_us')) {
    return true;
  }

  const name = (template.name || '').toLowerCase().trim();
  if (RETIRED_TEMPLATES.has(name)) return true;
  if (
    name.startsWith('sample_') ||
    name.startsWith('sample-') ||
    name === 'sample' ||
    name === 'hello_world' ||
    name.includes('_sample_')
  ) {
    return true;
  }

  return false;
}

/**
 * Backward-compatible helper for checking template exclusion.
 */
export function isMetaSampleTemplate(
  templateName: string,
  language?: string,
): boolean {
  return shouldExcludeTemplate({ name: templateName, language });
}
