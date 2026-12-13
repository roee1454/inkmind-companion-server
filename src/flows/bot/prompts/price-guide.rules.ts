/**
 * The non-binding price ranges the bot may quote, in ₪. A placeholder table the owner set for now; edit here.
 * Anything past the last row (a cover-up, a back piece, a sleeve) is never priced by the bot: it needs a
 * consultation, and the conversation goes to staff.
 */
export const PRICE_GUIDE = [
  { size: 'קטן, עד 5 ס"מ', min: 400, max: 700 },
  { size: 'בינוני, 5 עד 12 ס"מ', min: 700, max: 1400 },
  { size: 'גדול, 12 עד 20 ס"מ', min: 1400, max: 2800 },
] as const;

const shekel = (n: number) => `₪${n.toLocaleString('en-US')}`;

/** The block in the shared prompt: the ranges, and when not to give one. */
export function buildPriceGuideBlock(): string {
  const rows = PRICE_GUIDE.map(
    (r) => `- ${r.size}: ${shekel(r.min)} עד ${shekel(r.max)}`,
  ).join('\n');
  return `טווחי מחיר כלליים (הערכה שאינה מחייבת):
${rows}
- כשהלקוח שואל על מחיר או אומר שיעזוב אם יקר, תן את הטווח שמתאים לגודל שציין, ואמור שהמחיר הסופי נקבע אחרי הסקיצה לפי גודל, פירוט, צבע ומיקום. אם הגודל לא ידוע, שאל קודם בערך כמה ס"מ.
- כיסוי של קעקוע קיים (cover-up), גב מלא או חצי גב, שרוול, חזה מלא, או כל קעקוע גדול מ-20 ס"מ: אל תיתן טווח ואל תקבע תור קעקוע רגיל. הסבר שמקרה כזה דורש פגישת ייעוץ עם המקעקע, ובקש מהצוות להמשיך (call_staff עם consultation_alert).`;
}
