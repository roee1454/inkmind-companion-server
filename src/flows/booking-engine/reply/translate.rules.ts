// B-58 (Roee, 2026-12-16): the bot speaks Hebrew and English. A reply is composed and checked in Hebrew, then put
// into English for a customer who writes English; the English goes out only when it kept what was checked.

const NUMBER = /\d+(?:[.:/]\d+)*/gu;
const LINK = /https?:\/\/[^\s)]+/gu;

/**
 * A number or a link of the Hebrew reply that the English one lost or changed: the date, hour, price or link the
 * customer acts on. Null when everything was kept.
 */
export function lostInTranslation(hebrew: string, english: string): string | null {
  const kept = (found: string) => english.includes(found);
  const links = hebrew.match(LINK) ?? [];
  const missingLink = links.find((l) => !kept(l));
  if (missingLink) return missingLink;
  const numbers = hebrew.replace(LINK, ' ').match(NUMBER) ?? [];
  return numbers.find((n) => !kept(n)) ?? null;
}
