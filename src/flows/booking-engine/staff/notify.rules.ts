import { type BlacklistMark, blacklistWarning } from '../../../domain/customers/blacklist/blacklist.rules.js';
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
  open_settlement_card: { title: 'מקדמה להסדרה', message: 'תור לא התקיים ויש מקדמה שצריך להחליט מה עושים בה.', type: 'warning', link: 'card' },
  notify_details_changed: { title: 'הלקוח ביקש שינוי בקעקוע', message: 'הלקוח שינה פרטים של קעקוע שכבר נקבע.', type: 'warning', link: 'conversation' },
  notify_staff: { title: 'שיחה צריכה צוות', message: 'הבוט העביר שיחה לצוות.', type: 'warning', link: 'conversation' },
  hand_to_staff: { title: 'שיחה צריכה צוות', message: 'הלקוח צריך מענה מהצוות.', type: 'warning', link: 'conversation' },
  push_staff_reminder: { title: 'תזכורת: שיחה מחכה', message: 'שיחה שהצוות לקח עדיין מחכה לתשובה.', type: 'warning', link: 'conversation' },
  ask_staff_arrived: { title: 'הלקוח הגיע?', message: 'עברה חצי שעה מתחילת התור והלקוח לא כתב שהוא מאחר. אם הוא לא הגיע, הבוט יציע לו מועד חדש.', type: 'info', link: 'card' },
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
      out.push({ notice: step.note ? { ...notice, message: step.note } : notice, step });
    }
  return out;
}

/** BC-102: a notice about a customer on the studio's blacklist ends with the mark. */
export function withBlacklistWarning(message: string, mark: BlacklistMark | null): string {
  return mark ? `${message} שימו לב: ${blacklistWarning(mark)}.` : message;
}

/** What a parked question's notice reads (BC-087): who asked, what, and how long WhatsApp still lets staff answer. */
export interface ParkedNoticeFacts {
  customerName: string | null;
  question: string;
  askCount: number;
  /** Hours since it was parked, for the reminder and the escalation. */
  hoursWaiting: number;
  window: Date | null;
  now: Date;
  timeZone: string;
}

/** Effects of the parked-question machine (and its creation) that tell the team. */
export const PARKED_EFFECTS: readonly string[] = ['notify_parked', 'notify_asked_again', 'remind_parked', 'escalate_parked'];

/** The notice of one parked-question effect, or null for an effect that tells no one. */
export function parkedNotice(effect: string, f: ParkedNoticeFacts): StaffNotice | null {
  const who = f.customerName || 'לקוח';
  const window = windowNote(f);
  const say = (title: string, message: string, type: StaffNotice['type']): StaffNotice => ({ title, message: [message, window].filter(Boolean).join(' '), type, link: 'conversation' });
  switch (effect) {
    case 'notify_parked':
      return say('שאלה של לקוח מחכה לתשובה', `${who} שאל: "${f.question}". הבוט אמר שהצוות יחזור אליו, וממשיך בהזמנה.`, 'info');
    case 'notify_asked_again':
      return say('הלקוח שאל שוב', `${who} שאל שוב (${f.askCount} פעמים): "${f.question}".`, 'warning');
    case 'remind_parked':
      return say('תזכורת: שאלה מחכה לתשובה', `${who} מחכה כבר ${f.hoursWaiting} שעות לתשובה: "${f.question}".`, 'warning');
    case 'escalate_parked':
      return say('שאלה בלי תשובה כבר הרבה זמן', `${who} מחכה כבר ${f.hoursWaiting} שעות לתשובה, ואף אחד עוד לא ענה: "${f.question}".`, 'warning');
    default:
      return null;
  }
}

/** WhatsApp's window closes within a day: after it only a template reaches the customer. */
function windowNote(f: ParkedNoticeFacts): string | null {
  if (!f.window) return null;
  if (f.window <= f.now) return 'חלון 24 השעות של וואטסאפ כבר נסגר, אז אפשר לענות לו רק בתבנית מאושרת.';
  const at = new Intl.DateTimeFormat('he-IL', { timeZone: f.timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(f.window);
  return `אפשר לענות לו בהודעה רגילה עד ${at}.`;
}
