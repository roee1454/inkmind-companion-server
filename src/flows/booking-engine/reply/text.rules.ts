import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const KIND_LABEL = { consultation: 'פגישת ייעוץ', session: 'קעקוע', touch_up: 'טאצ\'אפ' } as const;

/**
 * Fills `{name}` placeholders of a studio text. A placeholder with no value is left out with the
 * space before it, so an edited text with an unknown name never shows braces to a customer.
 */
export function fillText(template: string, vars: Record<string, string>): string {
  return template
    .replace(/\s?\{(\w+)\}/gu, (match, name: string) => (name in vars ? match.replace(`{${name}}`, vars[name]!) : ''))
    .trim();
}

/** The date placeholders of a slot, in studio time (the process runs in the studio timezone). */
export function slotVars(start: Date): { weekday: string; date: string; time: string } {
  return {
    weekday: HEBREW_DAYS[start.getDay()]!,
    date: `${start.getDate()}.${start.getMonth() + 1}`,
    time: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
  };
}

/** The numbered list of an open question, rendered by code so the numbers always match `botQuestion`. */
export function renderOptions(q: BotQuestion | null): string | null {
  if (!q?.options.length) return null;
  return q.options.map((o, i) => `${i + 1}. ${o.label}`).join('\n');
}
