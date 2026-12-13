import type { Settings } from '../../../generated/prisma/client.js';
import { STUDIO_LOCATION_TEXT } from '../../../domain/whatsapp/customer-text.rules.js';
import { DEPOSIT_NOTICE_HOURS } from '../../../domain/settings/policy/cancellation-policy.rules.js';
import {
  SYSTEM_AI_MAX_TOKENS,
  SYSTEM_AI_MODEL,
} from '../../../integrations/anthropic/defaults.js';

/** What the bot needs to know about the studio, resolved from the settings row. */
export interface StudioAgentRuntimeConfig {
  studio: { name: string; timezone: string; currency: string };
  healthDeclaration: {
    formUrl: string | null;
    validityMonths: number;
    validitySummaryHebrew: string;
  };
  cancellation: { cutoffHours: number; summaryHebrew: string };
  deposit: {
    required: boolean;
    defaultAmount: number | null;
    paymentInstructions: string | null;
  };
  reviewLink: string | null;
  ironRules: { customInstructions: string | null };
  aiEngine: { enabled: boolean; maxTokens: number | null; model: string };
}

export function formatValiditySummaryHebrew(validityMonths: number): string {
  if (validityMonths === 0)
    return 'תקף לתור הנוכחי בלבד (חובה לחדש בכל תור חדש)';
  if (validityMonths === 3) return 'תקף ל-3 חודשים מיום החתימה';
  if (validityMonths === 6) return 'תקף לחצי שנה (6 חודשים) מיום החתימה';
  if (validityMonths === 12) return 'תקף לשנה אחת מיום החתימה';
  if (validityMonths === -1) return 'ללא תפוגה (תקף לצמיתות לאחר חתימה ראשונה)';
  return `תקף ל-${validityMonths} חודשים מיום החתימה`;
}

export function formatCancellationSummaryHebrew(cutoffHours: number): string {
  const cutoffText =
    cutoffHours === 0
      ? 'את התור עצמו הלקוח יכול לבטל מולך בכל עת.'
      : `את התור עצמו הלקוח יכול לבטל מולך עד ${cutoffHours} שעות לפני המועד. ביטול בהתראה קצרה מ-${cutoffHours} שעות אינו מאושר אוטומטית על ידך וחובה להעבירו להחלטת נציג אנושי (call_staff עם הסיבה 'cancel_request').`;

  return [
    'מדיניות ביטולים והחזר מקדמות בסטודיו:',
    `1. לפי מדיניות הסטודיו, בביטול פחות משבוע (${DEPOSIT_NOTICE_HOURS} שעות) מראש המקדמה אינה מוחזרת. עם זאת, לעולם אל תקבע/י בעצמך מול הלקוח שהמקדמה חולטה או שלא תוחזר: ההחלטה על החזר היא של נציג הסטודיו, ואת/ה מודיע/ה ללקוח שנציג יחזור אליו בנושא.`,
    '2. בביטול מעל שבוע מראש — המקדמה ניתנת להעברה לתור הבא או החזר לפי הנחיית נציג.',
    `3. ${cutoffText} זה נוגע לתור בלבד: המקדמה כפופה לסעיפים 1 ו-2 לפי כמה זמן מראש מבטלים. כשמסבירים ללקוח את המדיניות, סדר את הדברים לפי כמה מוקדם הוא מבטל (מעל שבוע, פחות משבוע, בימים האחרונים) ואל תציג "ביטול עצמאי עד X" לצד "המקדמה אינה מוחזרת" כאילו הם סותרים.`,
  ].join('\n');
}

const trimmed = (value: string | null | undefined) => value?.trim() || null;

/** The settings row (defaults already applied by the database) as the bot sees it. */
export function toStudioAgentConfig(row: Settings): StudioAgentRuntimeConfig {
  return {
    studio: {
      name: row.studioName.trim(),
      timezone: row.timezone.trim(),
      currency: row.currency.trim(),
    },
    healthDeclaration: {
      formUrl: trimmed(row.healthDeclarationFormUrl),
      validityMonths: row.healthDeclarationValidityMonths,
      validitySummaryHebrew: formatValiditySummaryHebrew(
        row.healthDeclarationValidityMonths,
      ),
    },
    cancellation: {
      cutoffHours: row.cancellationCutoffHours,
      summaryHebrew: formatCancellationSummaryHebrew(
        row.cancellationCutoffHours,
      ),
    },
    deposit: {
      required: row.depositRequired,
      defaultAmount: row.depositAmount,
      paymentInstructions: trimmed(row.paymentInstructions),
    },
    reviewLink: trimmed(row.googleReviewLink),
    ironRules: { customInstructions: trimmed(row.aiSystemInstructions) },
    aiEngine: {
      enabled: row.aiEnabled,
      maxTokens: SYSTEM_AI_MAX_TOKENS,
      model: trimmed(row.aiModel) ?? SYSTEM_AI_MODEL,
    },
  };
}

/**
 * Builds the top-level `<studio_operational_policies>` block with HIGHEST_OVERRIDE priority.
 * This guarantees the LLM strictly follows studio owner directives before any general rules.
 */
export function formatStudioPoliciesForPrompt(
  config: StudioAgentRuntimeConfig,
): string {
  const healthBlock = config.healthDeclaration.formUrl
    ? `- קישור רשמי ומחייב לטופס: ${config.healthDeclaration.formUrl}
- תוקף הצהרת בריאות: ${config.healthDeclaration.validitySummaryHebrew}.
- הנחיה מחייבת: בכל פעם שלקוח מבקש קישור, שואל על ההצהרה או היכן למלא — מסור אך ורק את הקישור המדויק הזה!`
    : `- קישור לטופס: טרם הוגדר קישור על ידי הסטודיו.
- איסור מוחלט להמציא קישור! מסור ללקוח בנעימות שהקישור יישלח אליו בהקדם על ידי הצוות.`;

  const paymentBlock = config.deposit.paymentInstructions
    ? `- הוראות תשלום מקדמה רשמיות:
${config.deposit.paymentInstructions}`
    : `- הוראות תשלום מקדמה: טרם הוגדרו פרטי ביט/העברה בהגדרות (הסבר ללקוח שהצוות יעביר לו פרטי תשלום).`;

  const depositRequiredLine = config.deposit.required
    ? `- חובת מקדמה: חובה לשלם מקדמה לשריון סופי של התור${config.deposit.defaultAmount ? ` (סכום ברירת מחדל: ₪${config.deposit.defaultAmount})` : ''}.`
    : `- חובת מקדמה: שריון תור אינו מחייב מקדמה מראש לפי מדיניות הסטודיו.`;

  const reviewBlock = config.reviewLink
    ? `- קישור רשמי לכתיבת ביקורת ב-Google: ${config.reviewLink} (השתמש בקישור זה בעת סיום תור או שאלת לקוח).`
    : `- קישור לביקורת Google: לא הוגדר קישור.`;

  return `<studio_operational_policies priority="HIGHEST_OVERRIDE">
ההגדרות והמדיניות להלן נקבעו ישירות על ידי הנהלת הסטודיו (${config.studio.name}) והן גוברות באופן מוחלט על כל הנחיה כללית, דוגמה או ברירת מחדל אחרת!
חל איסור מוחלט לפעול בניגוד לנתונים ולהגדרות הבאות:

1. שם הסטודיו: ${config.studio.name}
2. הצהרת בריאות דיגיטלית:
${healthBlock}
3. תשלום ומקדמות:
${paymentBlock}
${depositRequiredLine}
4. ביטולים ושינוי מועד:
${config.cancellation.summaryHebrew}
5. ביקורות ומשוב:
${reviewBlock}
6. כתובת ומיקום הסטודיו: ${STUDIO_LOCATION_TEXT}
   כשהלקוח שואל איפה הסטודיו, מה הכתובת או איך מגיעים — ענה ישירות במשפט אחד עם הכתובת הזו. אל תחזור על פרטי מקדמה, אישורים או סיכומים שכבר נמסרו, ואל תמציא פרטי כתובת נוספים.
</studio_operational_policies>`;
}
