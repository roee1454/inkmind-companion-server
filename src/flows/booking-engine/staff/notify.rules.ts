import type { EngineStep } from '../booking-engine.rules.js';

// Which machine effects tell the team (docs/bot-spec): a new card, a reminder about one, or a
// conversation that needs a person. The app route of the decision cards is `/bot-cards`.

export interface StaffNotice {
  title: string;
  message: string;
  type: 'info' | 'warning';
  /** `/bot-cards`, or the conversation (filled by the caller from the step). */
  link: 'cards' | 'conversation';
}

const NOTICES: Record<string, StaffNotice> = {
  open_estimate_card: { title: 'בקשה להערכת מחיר', message: 'לקוח שלח פרטים לקעקוע ומחכה להערכה.', type: 'info', link: 'cards' },
  add_to_estimate_card: { title: 'פרטים נוספים להערכה', message: 'הלקוח הוסיף פרטים לבקשה שמחכה להערכה.', type: 'info', link: 'cards' },
  remind_artist: { title: 'תזכורת: הערכה מחכה', message: 'בקשה עדיין מחכה להערכת מחיר.', type: 'warning', link: 'cards' },
  open_approval_card: { title: 'מועד לאישור', message: 'לקוח בחר מועד ומחכה לאישור הצוות.', type: 'info', link: 'cards' },
  remind_staff: { title: 'תזכורת: החלטה מחכה', message: 'כרטיס החלטה עדיין מחכה לצוות.', type: 'warning', link: 'cards' },
  open_proof_card: { title: 'אישור תשלום לבדיקה', message: 'לקוח שלח אישור תשלום מקדמה.', type: 'info', link: 'cards' },
  open_review_card: { title: 'הצהרת בריאות לבדיקה', message: 'הצהרת בריאות עם תשובה שצריכה עין של הצוות.', type: 'warning', link: 'cards' },
  open_settlement_card: { title: 'מקדמה להסדרה', message: 'תור בוטל ויש מקדמה שצריך להחליט מה עושים בה.', type: 'warning', link: 'cards' },
  notify_staff: { title: 'שיחה צריכה צוות', message: 'הבוט העביר שיחה לצוות.', type: 'warning', link: 'conversation' },
  hand_to_staff: { title: 'שיחה צריכה צוות', message: 'הלקוח צריך מענה מהצוות.', type: 'warning', link: 'conversation' },
  push_staff_reminder: { title: 'תזכורת: שיחה מחכה', message: 'שיחה שהצוות לקח עדיין מחכה לתשובה.', type: 'warning', link: 'conversation' },
  ask_staff_to_mark: { title: 'לסמן תור', message: 'תור הסתיים: לסמן אם הושלם או שהלקוח לא הגיע.', type: 'info', link: 'cards' },
};

/** The notices a set of machine moves gives the team, once per effect kind. */
export function staffNoticesFor(steps: readonly EngineStep[]): { notice: StaffNotice; step: EngineStep }[] {
  const seen = new Set<string>();
  const out: { notice: StaffNotice; step: EngineStep }[] = [];
  for (const step of steps)
    for (const effect of step.effects) {
      const notice = NOTICES[effect];
      if (!notice || seen.has(effect)) continue;
      seen.add(effect);
      out.push({ notice, step });
    }
  return out;
}
