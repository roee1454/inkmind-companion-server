import type { Language } from '../../turn/words.rules.js';

// BC-185: the owner's first message of every conversation. Code writes it, so it is always there and always the same;
// the model writes only what comes after it.

/** "ברוך הבא לINKMIND קעקועים"; the feminine form only for a customer who wrote of herself as a woman. */
export function welcomeText(gender: 'female' | 'male' | null, language: Language): string {
  if (language === 'en') return 'Welcome to INKMIND Tattoos';
  return `${gender === 'female' ? 'ברוכה הבאה' : 'ברוך הבא'} לINKMIND קעקועים`;
}

const HELLO = /^(?:(?:(?:היי|הי|שלום|אהלן)(?!\p{L})|ברו(?:ך הבא|כה הבאה|כים הבאים)(?!\p{L})(?: ל(?:INKMIND(?: קעקועים)?|סטודיו)(?!\p{L}))?)[\s,.!✨]*)+/u;

/** The model's messages without a greeting of their own, since the welcome before them is one. A reply that is only a greeting is kept. */
export function withoutHello(messages: readonly string[]): readonly string[] {
  const [first = '', ...rest] = messages;
  const left = [first.replace(HELLO, ''), ...rest].filter((m) => m.trim());
  return left.length ? left : messages;
}
