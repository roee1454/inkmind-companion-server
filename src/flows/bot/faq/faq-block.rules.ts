/** The studio's FAQs as a block of the cached prompt prefix. */

export const FAQ_BLOCK_MAX_ITEMS = 30;
export const FAQ_BLOCK_MAX_CHARS = 6000;

export interface FaqEntry {
  question: string;
  answer: string;
}

/**
 * Every FAQ in a fixed order, so the block is byte-identical from turn to turn and only changes when the
 * studio edits its FAQs. Capped so a long list can't grow the prefix without limit; entries past the cap
 * stay reachable through the `answer_faq` tool. Empty when the studio has none.
 */
export function buildFaqBlock(faqs: readonly FaqEntry[]): string {
  const lines: string[] = [];
  let size = 0;
  for (const faq of faqs.slice(0, FAQ_BLOCK_MAX_ITEMS)) {
    const question = faq.question.trim().replace(/\s+/g, ' ');
    const answer = faq.answer.trim();
    if (!question || !answer) continue;
    const entry = `<faq>\nש: ${question}\nת: ${answer}\n</faq>`;
    if (size + entry.length > FAQ_BLOCK_MAX_CHARS) break;
    lines.push(entry);
    size += entry.length;
  }
  if (lines.length === 0) return '';
  return `<studio_faq>
שאלות ותשובות שהסטודיו קבע. כששאלת הלקוח מתאימה לאחת מהן, ענה לפי התשובה שלה ישירות, בקיצור ובמילים שלך, בלי לקרוא לכלי. אם אין התאמה ברורה, השתמש ב-'answer_faq' או ב-call_staff. אל תנחש.
${lines.join('\n')}
</studio_faq>`;
}
