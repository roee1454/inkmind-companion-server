import type { EngineStep } from '../booking-engine.rules.js';

// Which machine effects tell the team (docs/bot-spec): a new card, a reminder about one, or a
// conversation that needs a person. A card opens in its customer's conversation, where the app shows it beside
// the messages (B-27); `/bot-cards` lists them all.

export interface StaffNotice {
  title: string;
  message: string;
  type: 'info' | 'warning';
  /**
   * `conversation`: the customer's conversation, filled by the caller from the step. `card`: the same, and
   * `/bot-cards` when the customer has no conversation. `cards`: the list itself.
   */
  link: 'card' | 'cards' | 'conversation';
}

const NOTICES: Record<string, StaffNotice> = {
  open_estimate_card: { title: 'בקשה להערכת מחיר', message: 'לקוח שלח פרטים לקעקוע ומחכה להערכה.', type: 'info', link: 'card' },
  add_to_estimate_card: { title: 'פרטים נוספים להערכה', message: 'הלקוח הוסיף פרטים לבקשה שמחכה להערכה.', type: 'info', link: 'card' },
  remind_artist: { title: 'תזכורת: הערכה מחכה', message: 'בקשה עדיין מחכה להערכת מחיר.', type: 'warning', link: 'card' },
  open_approval_card: { title: 'מועד לאישור', message: 'לקוח בחר מועד ומחכה לאישור הצוות.', type: 'info', link: 'card' },
  remind_staff: { title: 'תזכורת: החלטה מחכה', message: 'כרטיס החלטה עדיין מחכה לצוות.', type: 'warning', link: 'card' },
  open_proof_card: { title: 'אישור תשלום לבדיקה', message: 'לקוח שלח אישור תשלום מקדמה.', type: 'info', link: 'card' },
  open_review_card: { title: 'הצהרת בריאות לבדיקה', message: 'הצהרת בריאות עם תשובה שצריכה עין של הצוות.', type: 'warning', link: 'card' },
  open_settlement_card: { title: 'מקדמה להסדרה', message: 'תור בוטל ויש מקדמה שצריך להחליט מה עושים בה.', type: 'warning', link: 'card' },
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
