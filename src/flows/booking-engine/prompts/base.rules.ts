import type { Language } from '../turn/words.rules.js';

// What every model call of the bot knows, whatever its job (Roee, 2026-12-23).

const LANGUAGE: Record<Language, string> = { he: 'עברית', en: 'אנגלית (הבוט מנסח בעברית והקוד מתרגם לאנגלית)' };

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** "יום שלישי 15.12.2026", the studio's date (the process runs in the studio timezone). */
export function todayLabel(now: Date): string {
  return `יום ${HEBREW_DAYS[now.getDay()]} ${now.getDate()}.${now.getMonth() + 1}.${now.getFullYear()}`;
}

/** Today's date at the studio and the language spoken with the customer. */
export function studioBase(now: Date, language: Language): string {
  return `<studio>\nהיום: ${todayLabel(now)}\nשפת השיחה עם הלקוח: ${LANGUAGE[language]}\n</studio>`;
}

/** A call's system messages: its instructions, cached for an hour, then the base, which changes by day and customer. */
export function systemWithBase(instructions: string, base: string) {
  return [
    { role: 'system' as const, content: instructions, providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' as const, ttl: '1h' as const } } } },
    { role: 'system' as const, content: base },
  ];
}
