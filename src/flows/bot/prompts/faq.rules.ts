export interface FaqEntry {
  question: string;
  answer: string;
}

/**
 * The studio's FAQ as a block of the cached prompt. The bot answers from it without a tool call; it
 * changes only when the studio edits its FAQ, so the cache is rewritten rarely.
 */
export function buildFaqBlock(faqs: readonly FaqEntry[]): string {
  if (faqs.length === 0) return '';
  const entries = faqs
    .map((f) => `ש: ${f.question.trim()}\nת: ${f.answer.trim()}`)
    .join('\n\n');
  return `<studio_faq>
שאלות ותשובות שקבעה הנהלת הסטודיו. כשהלקוח שואל משהו שהן עונות עליו, ענה לפיהן במילים שלך, בקצרה. אם אין תשובה מתאימה כאן ובבלוקי המדיניות, אל תנחש: קרא ל-'call_staff' עם הסיבה 'unhandled_query'.
${entries}
</studio_faq>

`;
}
