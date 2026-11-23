import type { Settings } from '../../generated/prisma/client.js';
import { formatCancellationSummaryHebrew } from '../../modules/settings/policy/cancellation-policy.rules.js';
import { healthValiditySummary } from '../../modules/settings/studio-copy.js';

/** What the bot needs to know about the studio, resolved from the settings row. Ported from `studio-config.server.ts`. */
export interface StudioAgentRuntimeConfig {
  studio: {
    name: string;
    timezone: string;
    currency: string;
    locationText: string;
    piercingReferral: string;
  };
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
  aiEngine: { enabled: boolean };
}

const trimmed = (value: string | null | undefined) => value?.trim() || null;

/** The settings row (defaults already applied by the database) as the bot sees it. */
export function toStudioAgentConfig(row: Settings): StudioAgentRuntimeConfig {
  return {
    studio: {
      name: row.studioName.trim(),
      timezone: row.timezone.trim(),
      currency: row.currency.trim(),
      locationText: row.locationText.trim(),
      piercingReferral: row.piercingReferral.trim(),
    },
    healthDeclaration: {
      formUrl: trimmed(row.healthDeclarationFormUrl),
      validityMonths: row.healthDeclarationValidityMonths,
      validitySummaryHebrew: healthValiditySummary(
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
    aiEngine: { enabled: row.aiEnabled },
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
</studio_operational_policies>`;
}
