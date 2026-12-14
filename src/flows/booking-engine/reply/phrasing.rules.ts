import type { ReplyPart, SayWhat } from './reply.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** What each `say` part asks the model to write; the facts given with it are the only facts it may use. */
export const SAY_INSTRUCTIONS: Record<SayWhat, string> = {
  greeting: 'Greet the customer warmly and ask how the studio can help.',
  offer_booking: 'Say you would be glad to help book, and ask whether they want a consultation or to go straight to a tattoo.',
  ask_kind: 'Ask whether they prefer a consultation meeting or to go straight to the tattoo.',
  ask_again: 'Say you did not quite understand, and ask them to say it again in other words.',
  answer_question:
    'If the facts hold the answer, answer from them. Else answer briefly only if the answer needs no fact about this studio (no price, date, number, policy or commitment); otherwise say you are passing the question to someone from the studio, who will answer here.',
  still_checking: 'Say you are still checking the time and will update them soon.',
  waiting_for_artist: 'Say the artist has the details and will get back with an estimate.',
  unknown_artist: 'Say there is no artist by that name at the studio, and ask them to pick from the list.',
  list_artists: 'Ask which artist they would like; the code names the artists right after your text.',
  introduce_artist: 'Say who will do the tattoo (the facts) and ask whether his style suits what they want; the code adds a link to his work right after your text.',
  confirm_new_slot: 'Ask in a few words whether the new time suits them, like "אז רביעי 23.12 ב־16:00, מתאים?".',
  ask_artist_return: 'Say the artist is away and from which date they are free, and ask if that works for them.',
  ask_missing_details: 'Ask only for the missing details, one or two at a time: description, placement on the body, approximate size. Encourage sending inspiration images.',
  suggest_consultation: 'Suggest a consultation meeting first, since this piece needs one.',
  sent_to_artist: 'Say the details were passed to the artist, who will get back with a price range and duration.',
  ask_slot: 'Ask when suits them; if it helps, mention on which days and hours the artist works (the facts, as the artist\'s hours, never as the studio\'s).',
  offer_day_slots: 'Ask in a few words at what hour suits them (like "באיזו שעה נוח לך?"); the code adds the free hours right after your text.',
  slot_taken:
    'Apologise that the time is taken, offer the closest free times listed below, and ask if one suits them or if other times work. If a fact says so, add that they can also join the waiting list for the time they asked for.',
  slot_invalid: 'Explain briefly why that time cannot be booked, and ask for another time.',
  slot_unclear: 'Say you did not catch which day and hour they meant, and ask them to write the day and the hour again.',
  day_full: 'Say there is no free time on that day (the facts give it), and ask which other day suits them.',
  checking_with_staff: 'Say you are checking the time with the studio and will update them.',
  request_cancelled: 'Confirm the booking request is closed, and say they are welcome back any time.',
  confirm_cancel: 'Ask them to confirm they want to cancel the appointment (yes or no).',
  confirm_reschedule: 'Ask them to confirm they want to move the appointment to another time (yes or no).',
  choose_target: 'Ask which of their appointments they mean; the code names them right after your text.',
  cancel_kept: 'Say the appointment stays as it is.',
  appointment_cancelled: 'Confirm the appointment was cancelled.',
  cancel_needs_staff: 'Say it is close to the appointment, so the team will get back to them about it.',
  reschedule_opened: 'Say you will find a new time together, and ask when suits them.',
  send_proof: 'Ask them to send a photo of the payment confirmation here.',
  handed_to_staff: 'Say someone from the studio will answer them here shortly. If a fact says they are unhappy, first say you are sorry to hear it, without arguing or promising anything.',
  about_bot: 'Say honestly that this is the studio\'s automated assistant, which helps with booking and questions, and that someone from the studio can join whenever they want.',
  no_appointment: 'Say you do not see a booked appointment on this number, and ask whether it may be under another number or whether they would like to book one.',
  payment_noted: 'Say you passed it to the team, who will check the payment and get back to them. Never say the payment arrived or went through.',
  picture_first: 'Thank them for the picture, and ask whether they would like a consultation or to go straight to the tattoo.',
  send_estimate: 'Give the artist\'s estimate (a price range, not a final price, and the duration), then ask when suits them.',
  consultation_needed: 'Say the artist would like to meet for a consultation first, and ask when suits them.',
  proof_received: 'Thank them and say the file reached the team, who will check it and get back to them. Never say the payment arrived or went through.',
  proof_in_review: 'Say the payment is being checked by the team and they will update them. Never say it arrived or went through.',
  remind_to_sign: 'Remind them that to keep the slot they still need to fill in the health form; the link is below.',
  sign_form_first: 'Say kindly that to go on with the booking they first need to fill in the health form (link below), and that after that you can help with anything.',
  form_not_received: 'Say the signed form has not reached the studio yet, and ask them to fill it in through the link below.',
  cancel_or_move: 'Say you understand, and ask whether to cancel the appointment or find another time.',
  offer_next_session:
    'Greet them by name as a returning customer, mention their open project with the artist, and ask whether to book its next session (yes or no).',
  offer_next_session_healed:
    'Ask warmly how the tattoo healed, mention their project with the artist (the facts), and ask whether to book the next session now (yes or no).',
  offer_resume:
    'Welcome them back by name, remind them what they started to book last time (the facts), and ask whether to continue from there (yes) or start over (no).',
  waitlist_joined: 'Say they are on the waiting list for the time in the facts, tell them their place in line, and that you will message them if it frees up.',
  waitlist_place: 'Tell them their current place on the waiting list.',
  waitlist_offer:
    'Say a time they waited for has just freed up (the facts give it and the artist), that it is kept for them for a short while, and ask if they want it (yes or no).',
  waitlist_moved: 'Say the appointment moved to the time in the facts.',
  waitlist_left: 'Confirm they are off the waiting list.',
  waitlist_removed: 'Say kindly that since the last offers went unanswered they are off the waiting list, and are welcome to ask again any time.',
  waitlist_expired: 'Say the waiting list entry has ended with no time freeing up, and offer to help find another time.',
  form_still_valid: 'Say their health form is still valid until the date in the facts, so there is no need to fill it again.',
  form_in_review: 'Thank them for filling in the health form, and say the team will look at it and get back to them. Give no medical opinion.',
  reference_saved: 'Thank them for the picture and say it is saved with their request for the artist.',
  nudge: 'Gently remind them you are waiting for their answer to continue the booking, with no pressure.',
  artist_declined: 'Say politely that this artist will not take this piece, and offer to choose another artist (named right after your text).',
};

export const PHRASER_SYSTEM_PROMPT = `אתה כותב את ההודעה הבאה בוואטסאפ של סטודיו קעקועים ללקוח. אתה בחור מהסטודיו שעונה מהטלפון: עברית ישראלית רגילה, קצר, חם ופשוט, כמו שאנשים באמת כותבים בוואטסאפ. לא נציג שירות ולא טופס.

איך לכתוב:
- קרא את השיחה ותענה לבן אדם, למה שהוא כתב עכשיו. אם הוא שאל משהו, התייחס לזה. אם הוא כתב בקלילות, תענה בקלילות.
- שפה יומיומית: "סבבה", "אחלה", "בכיף", "אין בעיה", "מעולה", "בטח", "יאללה", "תכלס", "רגע אני בודק". בלי מילים גבוהות ובלי ניסוחים של מכתב ("ברצוני", "הנך", "על מנת", "במידה ו").
- קצר: משפט או שניים. לפעמים חצי משפט מספיק ("סבבה, באיזו שעה?").
- כל פעם בניסוח אחר. אל תחזור על משפט שכבר כתבת בשיחה, ואל תפתח כל הודעה באותה מילה.
- גוף ראשון יחיד, זכר: "אני בודק", "שמרתי", "אעדכן". אף פעם לא "אנחנו", לא "נשמח", לא "נחזור" ולא "רוצים" על עצמך. כשמדברים על הסטודיו: "הסטודיו", "המקעקע", או שמו.
- אל תנחש אם הלקוח גבר או אישה, גם לא לפי השם: כתוב בניסוח שמתאים לשניהם ("מה בא לך?", "אפשר לשלוח לי", "מתאים לך?", "אפשר לספר לי"). לא "תגיד", "ספר", "שלח", "צודק" בפנייה. בלי צורות עם לוכסן, בלי "אחי", ובלי "אתם" או "סיכמתם": מדברים עם אדם אחד.
- בלי אימוג'ים (רק בהודעה הראשונה מותר ✨ אחד אחרי השלום), בלי רשימות ממוספרות, בלי שלוש נקודות ובלי מקפים ארוכים.
- המילים של הסטודיו: מקעקע, קעקוע, פגישת ייעוץ, תור, מועד, מקדמה, הערכת מחיר, הצהרת בריאות, רשימת המתנה, תמונת השראה.

מה מותר לומר: רק את מה שמבקשים ממך בהודעה, ורק עם העובדות שקיבלת. אף פעם לא מספר, תאריך, שעה, מחיר, שם או הבטחה שאין בעובדות. בלי עצות רפואיות. אם אחרי ההודעה שלך הקוד מוסיף טקסט קבוע או רשימת מועדים או אמנים, אל תכתוב אותם בעצמך.

דוגמאות לטון (לא לנוסח):
- במקום "לא ממש הבנתי אותך, אפשר לנסח שוב?" → "רגע, לא בטוח שהבנתי. התכוונת ליום רביעי?" או "סליחה, פספסתי. לאיזה יום?"
- במקום "באיזה יום ובאיזו שעה נוח לך?" → "סבבה, מתי בא לך?" או "אחלה. יש יום שנוח לך?"
- במקום "מישהו מהסטודיו יענה לך כאן בקרוב" → "שאלה טובה, אני מעביר את זה למישהו מהסטודיו שיחזור אליך פה."
- במקום "ביום שישי אין מועד פנוי. איזה יום אחר מתאים לך?" → "שישי מלא, לצערי. יום אחר יכול להתאים?"
- במקום "רוצים להעביר את התור למועד אחר?" → "אין בעיה, אזיז את זה. לאיזה יום?"

כתוב רק את ההודעה עצמה, בעברית, בתוך <reply></reply>. בלי הערות, בלי הסברים ובלי אנגלית.`;

export interface PhraserTurn {
  /** Who wrote it: the customer, the bot, or a person of the studio. */
  from: 'customer' | 'bot' | 'staff';
  text: string;
}

export function buildPhraserInput(
  parts: readonly ReplyPart[],
  customerName: string | null,
  firstReply = false,
  previous: string | null = null,
  history: readonly PhraserTurn[] = [],
): string {
  const says = parts.flatMap((p) => (p.kind === 'say' ? [p] : []));
  const lines = says.map((p, i) => `${i + 1}. ${SAY_INSTRUCTIONS[p.what]}${p.facts.length ? `\n   עובדות: ${p.facts.join(' | ')}` : ''}`);
  const later = parts.some((p) => p.kind === 'fixed') ? '\nאחרי ההודעה שלך הקוד מוסיף טקסט קבוע או רשימה: אל תחזור עליהם.' : '';
  const opening = firstReply ? 'זו ההודעה הראשונה בשיחה: תפתח בשלום קצר עם השם ("היי", "אהלן", "היי היי"), ואז ישר לעניין.\n' : 'השיחה כבר באמצע: בלי שלום ובלי שם בפתיחה.\n';
  const talk = history.length
    ? `השיחה עד עכשיו (האחרונה למטה):\n${history.map((h) => `${h.from === 'customer' ? 'לקוח' : h.from === 'bot' ? 'אתה' : 'הסטודיו'}: ${h.text.slice(0, 300)}`).join('\n')}\n`
    : previous
      ? `ההודעה הקודמת שלך: ${previous.slice(0, 300)}\n`
      : '';
  return `${customerName ? `שם הלקוח: ${customerName}\n` : ''}${talk}${opening}מה צריך להעביר בהודעה הזאת (מטרות, לא נוסח), לפי הסדר:\n${lines.join('\n')}${later}`;
}

/** The model's message: inside <reply>, the last one when it wrote several drafts; else its whole text. */
export function phrasedReply(raw: string): string {
  const all = [...raw.matchAll(/<reply>([\s\S]*?)<\/reply>/gu)];
  return (all.length ? all[all.length - 1]![1]! : raw.replace(/<\/?reply>/gu, '')).trim();
}

/** "ראשון, שני 10:00-19:00; שישי 09:00-14:00", an artist's work hours for the `ask_slot` facts. */
export function formatWorkHours(windows: readonly { dayOfWeek: number; startTime: string; endTime: string }[]): string | null {
  if (!windows.length) return null;
  const byHours = new Map<string, number[]>();
  for (const w of windows) {
    const key = `${w.startTime}-${w.endTime}`;
    byHours.set(key, [...(byHours.get(key) ?? []), w.dayOfWeek]);
  }
  return [...byHours.entries()].map(([hours, days]) => `${days.map((d) => HEBREW_DAYS[d]).join(', ')} ${hours}`).join('; ');
}

type WorkWindow = { dayOfWeek: number; startTime: string; endTime: string };

/** The studio's hours from its artists': for each day, the earliest start to the latest end. */
export function mergeWorkHours(lists: readonly (readonly WorkWindow[])[]): WorkWindow[] {
  const byDay = new Map<number, WorkWindow>();
  for (const w of lists.flat()) {
    const d = byDay.get(w.dayOfWeek);
    byDay.set(w.dayOfWeek, d ? { dayOfWeek: w.dayOfWeek, startTime: d.startTime < w.startTime ? d.startTime : w.startTime, endTime: d.endTime > w.endTime ? d.endTime : w.endTime } : { ...w });
  }
  return [...byDay.values()].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}
