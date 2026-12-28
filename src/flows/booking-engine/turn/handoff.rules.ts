/** The reason the app shows on a handed-over conversation (its staffReasonLabel). */
export const HANDOFF_REASON = {
  wants_human: 'customer_asked_for_human',
  medical: 'consultation_alert',
  unclear: 'unhandled_query',
  // B-82: a complaint, a foreign language and a medical question are each named for what they are.
  complaint: 'complaint',
  minor: 'consultation_alert',
  offensive: 'unhandled_query',
  language: 'foreign_language',
  other_person: 'customer_asked_for_human',
  artist_change: 'artist_assignment',
} as const;

/** What staff read on a handed-over conversation: why the bot stopped (every handoff must say it). */
export const HANDOFF_DETAILS = {
  wants_human: 'הלקוח ביקש לדבר עם בן אדם.',
  medical: 'הלקוח שאל או סיפר משהו רפואי, והבוט לא עונה על זה.',
  unclear: 'הבוט לא הצליח להבין מה הלקוח רוצה אחרי כמה ניסיונות.',
  complaint: 'הלקוח לא מרוצה ממשהו שקרה ורוצה תשומת לב אנושית.',
  minor: 'ייתכן שהלקוח מתחת לגיל 18. צריך לבדוק לפני שמתקדמים.',
  offensive: 'הלקוח כתב הודעה פוגענית או לא ראויה.',
  language: 'הלקוח כתב בשפה שהבוט לא עונה בה.',
  other_person: 'מי שכותב אומר שהוא לא הלקוח או שהוא מדבר בשם מישהו אחר.',
  artist_change: 'הלקוח לא רוצה את המקעקע שהתור עבר אליו. צריך לסגור איתו מקעקע אחר, מועד אחר או ביטול.',
} as const satisfies Record<keyof typeof HANDOFF_REASON, string>;

/** Messages in a row the bot asks about when it did not understand; the next unclear one goes to staff (X9, BC-181). */
export const MOST_ASK_AGAIN = 2;

/** How many of the last turns, newest first, were unclear in a row: asked again, or read with low confidence (B-81). */
export function unclearStreak(turns: readonly { decision: unknown; interpretation: unknown }[]): number {
  const understood = turns.findIndex((t) => {
    const decision = t.decision as { do?: string; reply?: string } | null;
    const askedAgain = decision?.do === 'reply' && decision.reply === 'ask_again';
    return !askedAgain && (t.interpretation as { confidence?: string } | null)?.confidence !== 'low';
  });
  return understood === -1 ? turns.length : understood;
}
