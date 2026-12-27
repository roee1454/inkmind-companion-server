import type { TemplateVariable } from './catalog.rules.js';

// A wording is a template text staff wrote in the app, with `{name}` variables, sent to Meta for approval in place of
// an original template (BC-101). The rules here are the ones Meta's review applies by machine: a wording that breaks
// one is refused within seconds, so it is stopped before it is sent.

export const WORDING_LANGUAGES = ['he', 'en'] as const;
export type WordingLanguage = (typeof WORDING_LANGUAGES)[number];

/** Meta's limit for the body of a template. */
export const WORDING_MAX_LENGTH = 1024;

const VARIABLE = /\{(\w+)\}/g;
const WORD = /[\p{L}\p{N}]/u;

/** The language of a wording for a language code a send or Meta uses (`he`, `en`, `en_GB`); null for any other. */
export function wordingLanguage(code: string | null | undefined): WordingLanguage | null {
  const base = (code ?? '').toLowerCase().split(/[_-]/)[0];
  return base === 'he' || base === 'en' ? base : null;
}

/** The text without what Meta refuses or ignores: tabs, runs of spaces, more than one empty line, space at the ends. */
export function tidyWording(body: string): string {
  return body
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The variables of a wording in the order they first appear: the order Meta numbers them. */
export function variablesOf(body: string): string[] {
  return [...new Set([...body.matchAll(VARIABLE)].map((m) => m[1]!))];
}

/** The wording as Meta takes it: `{name}` becomes `{{1}}`, numbered by first appearance. */
export function compileWording(body: string): { text: string; order: string[] } {
  const order = variablesOf(body);
  return { text: body.replace(VARIABLE, (_, key: string) => `{{${order.indexOf(key) + 1}}}`), order };
}

/** A template text from Meta (`{{2}}`) in the form staff write (`{day}`), by the variables it is sent with. */
export function namedBody(metaText: string, order: readonly string[]): string {
  return metaText.replace(/\{\{(\d+)\}\}/g, (whole, n: string) => {
    const key = order[Number(n) - 1];
    return key ? `{${key}}` : whole;
  });
}

/** The wording with its variables filled, as the customer reads it. */
export function fillWording(body: string, values: Readonly<Record<string, string>>): string {
  return body.replace(VARIABLE, (whole, key: string) => values[key] ?? whole);
}

/**
 * The first rule of Meta's review the wording breaks, in words staff can act on; null when it may be sent. `body` is
 * already tidied.
 */
export function wordingProblem(body: string, variables: readonly TemplateVariable[]): string | null {
  if (!body) return 'הנוסח ריק.';
  if (/\{\{|\}\}/.test(body)) return 'משתנה נכתב בסוגריים מסולסלים בודדים, כמו {name}. מטא ממספרת אותם בעצמה.';
  if (/[{}]/.test(body.replace(VARIABLE, ''))) return 'יש בנוסח סוגר מסולסל בלי משתנה. צריך למחוק אותו או להוסיף משתנה מהרשימה.';

  const known = new Set(variables.map((v) => v.key));
  const used = [...body.matchAll(VARIABLE)];
  const unknown = used.find((m) => !known.has(m[1]!));
  if (unknown) return `המשתנה {${unknown[1]}} לא קיים בתבנית הזאת.`;

  const fixed = body.split(VARIABLE).filter((_, i) => i % 2 === 0);
  if (used.length) {
    // A mark or an emoji is not enough for Meta: a word has to come before the first variable and after the last.
    if (!WORD.test(fixed[0]!)) return 'מטא לא מאשרת נוסח שמתחיל במשתנה. צריך מילה לפניו, למשל "היי".';
    if (!WORD.test(fixed.at(-1)!)) return 'מטא לא מאשרת נוסח שמסתיים במשתנה. צריך לפחות מילה אחת אחריו.';
    if (fixed.slice(1, -1).some((between) => !WORD.test(between))) return 'בין שני משתנים צריכה להיות לפחות מילה אחת.';
  }

  const words = fixed.join(' ').split(/\s+/).filter((w) => WORD.test(w)).length;
  const needed = 2 * used.length + 1;
  if (used.length && words < needed)
    return `יש בנוסח ${used.length} משתנים, ומטא דורשת לפחות ${needed} מילים רגילות לצידם. כרגע יש ${words}.`;

  if (compileWording(body).text.length > WORDING_MAX_LENGTH) return `הנוסח ארוך מדי: עד ${WORDING_MAX_LENGTH} תווים.`;
  return null;
}

/** Where a wording stands, as the app shows it. `marketing`: Meta approved it, but not as a service message. */
export type WordingState = 'waiting' | 'approved' | 'marketing' | 'rejected' | 'stopped';

interface MetaFacts {
  metaStatus: string;
  category: string;
}

const WAITING = new Set(['PENDING', 'IN_APPEAL']);

export function wordingState(w: MetaFacts): WordingState {
  if (WAITING.has(w.metaStatus)) return 'waiting';
  if (w.metaStatus === 'APPROVED') return w.category === 'UTILITY' ? 'approved' : 'marketing';
  return w.metaStatus === 'REJECTED' ? 'rejected' : 'stopped';
}

/** The status a webhook event leaves a template in; null for an event that does not change it (a quality flag). */
export function statusAfterEvent(event: string | null): string | null {
  if (!event || event === 'FLAGGED') return null;
  return event === 'REINSTATED' ? 'APPROVED' : event;
}

/** What Meta says about a wording now. A part it did not report is left as it was. */
export interface MetaReport {
  status?: string | null;
  category?: string | null;
  reason?: string | null;
}

/** `restored`: approved again after Meta had stopped it; staff choose whether to send it again. */
export type WordingOutcome = 'approved' | 'marketing' | 'rejected' | 'stopped' | 'restored';

/**
 * A wording after a report from Meta. Meta's answer to a wording that waited puts it in use (staff asked for it);
 * anything that makes it unsendable takes it out of use, and the original goes out again.
 */
export function afterMetaReport(
  row: MetaFacts & { inUse: boolean },
  report: MetaReport,
): MetaFacts & { inUse: boolean; outcome: WordingOutcome | null } {
  const next = { metaStatus: report.status || row.metaStatus, category: report.category || row.category };
  const before = wordingState(row);
  const after = wordingState(next);
  if (before === after) return { ...next, inUse: row.inUse, outcome: null };
  if (after === 'approved') return { ...next, inUse: before === 'waiting', outcome: before === 'waiting' ? 'approved' : 'restored' };
  if (after === 'marketing' || after === 'rejected') return { ...next, inUse: false, outcome: after };
  return { ...next, inUse: false, outcome: row.inUse ? 'stopped' : null };
}

const REJECTION: Record<string, string> = {
  INVALID_FORMAT: 'המבנה לא תקין (משתנים, סוגריים או שורות ריקות)',
  PROMOTIONAL: 'התוכן נראה שיווקי',
  INCORRECT_CATEGORY: 'התוכן לא מתאים להודעת שירות',
  TAG_CONTENT_MISMATCH: 'התוכן לא מתאים להודעת שירות',
  ABUSIVE_CONTENT: 'התוכן סומן כפוגעני',
  SCAM: 'התוכן סומן כחשוד',
};

/** Why Meta refused a wording, in staff's words. */
export function rejectionText(reason: string | null | undefined): string {
  return REJECTION[reason ?? ''] ?? 'מטא לא מסרה סיבה';
}

/** What staff are told when Meta decided about a wording. */
export function wordingNotice(
  outcome: WordingOutcome,
  wording: { label: string; language: string; reason: string | null },
): { title: string; message: string; type: 'success' | 'warning' | 'info' } {
  const which = `"${wording.label}"${wording.language === 'en' ? ' (באנגלית)' : ''}`;
  switch (outcome) {
    case 'approved':
      return { title: 'מטא אישרה נוסח חדש', message: `הנוסח החדש של ${which} אושר, ומעכשיו הוא נשלח ללקוחות.`, type: 'success' };
    case 'rejected':
      return {
        title: 'מטא לא אישרה נוסח חדש',
        message: `הנוסח החדש של ${which} לא אושר: ${rejectionText(wording.reason)}. הנוסח הקודם ממשיך להישלח.`,
        type: 'warning',
      };
    case 'marketing':
      return {
        title: 'מטא סיווגה נוסח חדש כשיווקי',
        message: `מטא סיווגה את הנוסח החדש של ${which} כהודעה שיווקית, ולכן הוא לא נשלח. הנוסח הקודם ממשיך להישלח. אפשר לנסח מחדש בלי מבצעים, הטבות או פנייה שיווקית.`,
        type: 'warning',
      };
    case 'stopped':
      return { title: 'מטא עצרה נוסח שהיה בשימוש', message: `מטא עצרה את הנוסח שלך ל${which}. בינתיים נשלח הנוסח המקורי.`, type: 'warning' };
    case 'restored':
      return { title: 'נוסח שנעצר מאושר שוב', message: `הנוסח שלך ל${which} מאושר שוב במטא. אפשר לחזור להשתמש בו בהגדרות הבוט.`, type: 'info' };
  }
}

/** A wording's own name on Meta: the original's name and a suffix that never repeats. */
export function wordingMetaName(templateKey: string, suffix: string): string {
  return `${templateKey}_w${suffix}`;
}

/** Whether a template on Meta is a wording sent from the app, by its name (with or without a row here). */
export function isWordingName(name: string, templateKeys: readonly string[]): boolean {
  const m = /^(.+)_w[0-9a-f]{8}$/.exec(name);
  return Boolean(m && templateKeys.includes(m[1]!));
}
