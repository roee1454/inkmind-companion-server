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
} as const satisfies Record<keyof typeof HANDOFF_REASON, string>;
