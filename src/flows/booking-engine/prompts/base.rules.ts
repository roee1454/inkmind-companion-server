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

/**
 * BC-120: what the studio wrote about itself for the bot (`Settings.botContext`), as a data block. The text never
 * closes its own block, and an empty text is no block at all.
 */
export function studioContext(text: string): string | null {
  const body = text.trim().replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
  return body ? `<studio_context>\n${body}\n</studio_context>` : null;
}

const CACHED = { anthropic: { cacheControl: { type: 'ephemeral' as const, ttl: '1h' as const } } };

/**
 * A call's system messages, the longest-lived first, because a cache entry holds everything before its mark: the
 * call's instructions, then the studio's own context (BC-120), each cached for an hour, then the base, which changes
 * by day and customer and is never cached. The context has a mark of its own, so an edit by the studio rewrites only
 * the context and still reads the instructions from the cache.
 */
export function systemWithBase(instructions: string, context: string | null, base: string) {
  return [
    { role: 'system' as const, content: instructions, providerOptions: CACHED },
    ...(context ? [{ role: 'system' as const, content: context, providerOptions: CACHED }] : []),
    { role: 'system' as const, content: base },
  ];
}
