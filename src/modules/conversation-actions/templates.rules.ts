/** Meta message templates as the CRM lists and fills them. Copied from the old `messages.ts` and `utils/templates.ts`. */
export const KNOWN_TEMPLATE_METADATA: Record<
  string,
  { label: string; description: string; paramLabels: string[] }
> = {
  appointment_reminder_3d: {
    label: 'תזכורת תור (3 ימים לפני)',
    description: 'הודעת תזכורת מוקדמת לתור עם תאריך, שעה ושם המקעקע',
    paramLabels: ['שם הלקוח/ה', 'יום ותאריך התור', 'שעת התור', 'שם המקעקע/ת'],
  },
  appointment_reminder_1d: {
    label: 'תזכורת תור (יום לפני)',
    description: 'תזכורת אחרונה יום לפני התור כולל הנחיות הגעה והיערכות',
    paramLabels: ['שם הלקוח/ה', 'שעת התור', 'שם המקעקע/ת'],
  },
  healing_check: {
    label: 'בדיקת החלמה',
    description: 'בסוף תקופת ההחלמה אחרי סשן',
    paramLabels: ['שם הלקוח/ה'],
  },
  healing_check_next_session: {
    label: 'בדיקת החלמה והזמנה לסשן הבא',
    description: 'בסוף תקופת ההחלמה, באמצע פרויקט של כמה מפגשים',
    paramLabels: ['שם הלקוח/ה'],
  },
  review_request: {
    label: 'בקשת ביקורת',
    description: 'בסוף הפרויקט, עם הקישור לביקורת בגוגל',
    paramLabels: ['שם הלקוח/ה', 'קישור לביקורת בגוגל'],
  },
  nps_request: {
    label: 'שאלת משוב (1–10)',
    description: 'בסוף הפרויקט, כשהסטודיו שואל קודם על דירוג',
    paramLabels: ['שם הלקוח/ה'],
  },
  consultation_followup: {
    label: 'מעקב אחרי פגישת ייעוץ',
    description: 'כמה ימים אחרי ייעוץ, כשלא נקבע קעקוע',
    paramLabels: ['שם הלקוח/ה'],
  },
  general_update: {
    label: 'עדכון כללי / יצירת קשר',
    description: 'פתיחה מחודשת של חלון ההודעות מול הלקוח/ה',
    paramLabels: ['שם הלקוח/ה', 'תוכן העדכון'],
  },
  health_declaration_notice: {
    label: 'קישור להצהרת בריאות',
    description: 'הודעת תבנית עם קישור למילוי הצהרת בריאות דיגיטלית',
    paramLabels: ['שם הלקוח/ה'],
  },
};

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

  const knownMeta = KNOWN_TEMPLATE_METADATA[templateName];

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
