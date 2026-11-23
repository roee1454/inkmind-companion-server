import { studioWeekReference } from '../../../../common/time/week-reference.js';

export function buildTemporalReference(): string {
  const ref = studioWeekReference();
  return `
<temporal_reference>
[הקשר זמן — שימוש חובה, אל תחשב תאריכים בעצמך]
- היום: ${ref.today} (יום ${ref.weekday})
- "השבוע" (ראשון–שבת): ${ref.thisWeek.from} עד ${ref.thisWeek.to}
- "שבוע הבא" (ראשון–שבת): ${ref.nextWeek.from} עד ${ref.nextWeek.to}
השתמש אך ורק בתאריכים האלה לשאילתות יחסיות ("היום", "מחר", "השבוע", "שבוע הבא"). ל"מחר" הוסף יום אחד לתאריך "היום" שלמעלה.
איך אומרים תאריך ללקוח: בעברית טבעית ותקנית — "ראשון ה-26.7" או "מחר ב-16:00". לעולם לא פורמט ISO כמו "2026-07-26" (הוא נשאר לכלים בלבד). שנה מציינים רק אם היא לא השנה הנוכחית.
</temporal_reference>`;
}
