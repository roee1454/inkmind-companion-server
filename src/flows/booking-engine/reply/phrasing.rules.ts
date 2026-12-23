import { sentAt } from '../interpret/interpretation.rules.js';
import { z } from 'zod';
import { escapeText, type ChatLine } from '../interpret/interpretation.rules.js';
import type { ReplyPart, SayWhat } from './reply.rules.js';
import { PHRASER_TOPICS } from '../../../domain/conversations/parked-questions/parked-questions.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/**
 * The goal of each `say` part, in Hebrew like the rest of the phraser's prompt (prompts/phraser.md). Goals, never
 * wording: the old English one-liners were copied almost word for word, and every reply sounded the same.
 */
export const SAY_INSTRUCTIONS: Record<SayWhat, string> = {
  greeting: 'לברך בחום ולשאול במה אפשר לעזור.',
  offer_booking: 'להציע לעזור לקבוע, ולשאול אם בא לו פגישת ייעוץ קודם או ישר לקעקוע.',
  ask_kind: 'לשאול אם מעדיפים פגישת ייעוץ קודם או לקבוע ישר לקעקוע.',
  ask_again: 'להגיד בפשטות שלא בטוח שהבנת, ולשאול שאלה ממוקדת על מה שחסר (מה שהבוט מחכה לו לפי השיחה), לא "אפשר לנסח שוב".',
  invite_booking: 'בסוף, במשפט קצר אחד, להציע לקבוע פגישת ייעוץ או קעקוע אם מתאים לו (בלי רשימה ממוספרת ובלי לחץ).',
  answer_question:
    'לענות על השאלה מתוך העובדות. אין תשובה בעובדות ואי אפשר לענות בלי עובדה על הסטודיו: משפט אחד שאת זה אתה בודק עם הסטודיו ושמישהו מהצוות יחזור אליו על זה כאן, ולסמן parked. לא לסיים בזה כשיש מטרה נוספת: ממשיכים אליה. אם בעובדות כתוב שכבר העברת את השאלה לצוות, לא להבטיח שוב אלא להגיד שזה עדיין אצל הצוות. שאלה כללית על קעקועים: לענות בקצרה. מחיר: המקעקע נותן הערכה (טווח מחירים), וזה משתנה מקעקוע לקעקוע; אף פעם לא parked ולא מספר שלא בעובדות.',
  resume_flow:
    'אחרי התשובה, לחזור בטבעיות להזמנה: לשאול את השאלה הפתוחה שבעובדות, או לבקש את מה שחסר, במילים אחרות מהפעם הקודמת ("בינתיים" כשהשאלה הקודמת הועברה לצוות). אם בעובדות אין שאלה, משפט קצר על מה שקורה עכשיו, בלי שאלה.',
  availability_answer:
    'לפתוח בתשובה לשאלת היומן של הלקוח, רק מתוך העובדות: פנוי או לא פנוי, ושעות או ימים כמו שהם כתובים. אם בעובדות כתוב לשאול משהו (שעה, יום), זו השאלה היחידה בהודעה. לעולם לא להגיד ששמרת, ששריינת או שקבעת, ולא להבטיח שהמועד יישאר; לא להגיד שתבדוק עם הסטודיו, אלא אם העובדות אומרות את זה.',
  haggle: 'להגיב בנימוס למיקוח: המחיר נקבע על ידי המקעקע לפי העבודה, להזכיר את ההערכה אם יש בעובדות, ולא להבטיח הנחה. אפשר להציע לדבר איתו על גודל או פירוט.',
  hold_on: 'להגיד בקצרה שאין לחץ ושאתה פה כשיהיה מוכן. בלי לחזור על השאלה הפתוחה.',
  undo: 'להרגיע בקצרה שלא שינית כלום, והכל נשאר כמו שהיה.',
  thanks: 'לענות לתודה בקצרה ובחום. בלי שאלה חדשה.',
  still_checking: 'להגיד שעוד מחכים לתשובה מהסטודיו על המועד, ושתעדכן ברגע שיש.',
  waiting_for_artist: 'להגיד שהמקעקע קיבל את הפרטים ויחזור עם הערכת מחיר ומשך, ושתעדכן.',
  unknown_artist: 'להגיד שאין בסטודיו מקעקע בשם הזה (השם בעובדות), ולבקש לבחור מהמקעקעים שהקוד מוסיף.',
  list_artists: 'לשאול אצל איזה מקעקע בא לו. הקוד מוסיף את השמות והקישורים לעבודות מיד אחרי ההודעה שלך.',
  introduce_artist: 'להגיד מי המקעקע שיעשה את הקעקוע (מהעובדות) ולשאול אם הסגנון שלו מתאים. הקוד מוסיף קישור לעבודות.',
  confirm_new_slot: 'לשאול במילים ספורות אם המועד החדש מתאים, עם היום והשעה מהעובדות.',
  ask_artist_return: 'להגיד שהמקעקע לא זמין עד התאריך שבעובדות, ולשאול אם מתאים לחכות לו.',
  ask_missing_details: 'לבקש רק את מה שחסר לפי העובדות, אחד או שניים בכל פעם, ולעודד לשלוח תמונת השראה. אם הלקוח כבר נתן חלק, להתייחס אליו. אם נאמר שהלקוח שלח תמונות השראה: להבין שיש לו כנראה רעיון מסוים למראה ולגודל, לשאול פעם אחת בלבד בנחת על מה שחסר, ולהגיד שאם הוא לא יודע זה בסדר גמור והמקעקע יעריך לפי התמונות.',
  suggest_consultation: 'להציע לשבת קודם על פגישת ייעוץ, כי עבודה כזאת צריכה תכנון עם המקעקע.',
  sent_to_artist: 'להגיד שהפרטים עברו למקעקע, שיחזור עם טווח מחיר ומשך, ושתעדכן כאן.',
  ask_slot: 'לשאול איזה יום נוח. אם יש בעובדות ימים ושעות של המקעקע, אפשר להזכיר אותם (כשעות שלו, לא של הסטודיו).',
  offer_day_slots: 'לשאול בקצרה איזו שעה נוחה. הקוד מוסיף את השעות הפנויות מיד אחרי ההודעה שלך. אם בעובדות כתוב מה הלקוח ביקש קודם, להגיד שבדקת את היום הזה ואלה השעות הפנויות בו.',
  slot_taken:
    'להתנצל שהמועד תפוס ולשאול אם אחד המועדים שהקוד מוסיף מתאים או זמן אחר. אם כתוב בעובדות, להוסיף שאפשר להיכנס לרשימת המתנה על המועד שביקש.',
  slot_invalid: 'להסביר בקצרה למה אי אפשר לקבוע את המועד הזה (הסיבה בעובדות), ולשאול על מועד אחר.',
  slot_unclear: 'להגיד שלא הבנת איזה יום ושעה, ולבקש יום ושעה, למשל תאריך. אם בעובדות כתוב שהתאריך לא קיים, להגיד את זה ולבקש תאריך אחר.',
  day_full: 'להגיד שאין מקום ביום שבעובדות, עם הסיבה שבעובדות ועם התאריך. אם כתוב שהמועדים הקרובים מופיעים אחרי, להגיד שאלה המועדים הקרובים ולא לפרט אותם; אחרת לשאול איזה יום אחר מתאים.',
  part_full: 'להגיד שבחלק היום שביקש אין מקום ביום שבעובדות, ושהשעות שמופיעות אחרי הן מה שפנוי באותו יום. לא לפרט אותן.',
  pick_up: 'הצוות החזיר את השיחה אליך. להמשיך מאיפה שעצרתם: לשאול שוב בקצרה את השאלה הפתוחה שבעובדות, בלי להתנצל ובלי להסביר.',
  ask_which_day: 'לשאול לאיזה יום, בקצרה. השעה כבר ידועה.',
  checking_with_staff: 'להגיד שהעברת את המועד לאישור הסטודיו ושתעדכן ברגע שיש תשובה. לא להגיד שהמועד שמור.',
  request_cancelled: 'לאשר שסגרת את הבקשה הפתוחה (בקשה, לא תור), ולהגיד שאפשר לחזור מתי שרוצים. אם בעובדות יש תור שנשאר, לומר בקצרה שהוא נשאר. אף פעם לא לומר שביטלת תור.',
  confirm_cancel: 'לבקש אישור שרוצים לבטל את התור שבעובדות, עם היום והשעה שלו ובשביל מי הוא אם כתוב (כן או לא).',
  confirm_reschedule: 'לבקש אישור שרוצים להזיז את התור שבעובדות למועד אחר (כן או לא).',
  choose_target: 'לשאול לאיזה מהתורים הכוונה. הקוד מוסיף את התורים מיד אחרי ההודעה שלך.',
  cancel_kept: 'להגיד שהתור נשאר כמו שהוא.',
  appointment_cancelled: 'לאשר שהתור שבעובדות בוטל, ובשביל מי הוא היה אם כתוב, ולהגיד שאפשר לחזור לקבוע מתי שרוצים.',
  cancel_needs_staff: 'להגיד שהתור קרוב, אז מישהו מהסטודיו יחזור אליו לגבי זה כאן.',
  reschedule_opened: 'להגיד שתמצאו מועד חדש ביחד, ולשאול איזה יום נוח. אם בעובדות כתוב שהתור הקיים נשאר, לומר את זה.',
  handed_to_staff:
    'להגיד שמישהו מהסטודיו יענה כאן בקרוב. אם בעובדות כתוב שהלקוח לא מרוצה, קודם להגיד שאתה מצטער לשמוע, בלי להתווכח ובלי להבטיח. בלי "בטח" כשהלקוח לא ביקש משהו.',
  about_bot: 'להגיד בכנות ובקלילות שזה העוזר האוטומטי של הסטודיו, שעוזר בתורים ובשאלות, ושאפשר לדבר עם מישהו מהסטודיו מתי שרוצים.',
  no_appointment: 'להגיד שלא מוצא תור על המספר הזה, ולשאול אם אולי נקבע על מספר אחר או אם לקבוע תור.',
  payment_noted: 'להגיד שהעברת לצוות לבדוק את התשלום ושיעדכנו. אף פעם לא להגיד שהתשלום הגיע או עבר.',
  picture_first: 'להודות על התמונה ולשאול אם בא לו פגישת ייעוץ קודם או ישר לקעקוע.',
  consultation_needed: 'להגיד שהמקעקע רוצה לשבת קודם על פגישת ייעוץ, ולשאול איזה יום נוח.',
  no_deposit_due: 'להגיד שאין מקדמה שמחכה לתשלום כרגע, אז אין צורך לשלוח אישור.',
  claim_received: 'להגיד שהעברת לצוות לבדוק שהתשלום הגיע, ושאם יש צילום של אישור ההעברה אפשר לשלוח אותו לכאן. אף פעם לא להגיד שהתשלום הגיע או עבר.',
  proof_received: 'להודות ולהגיד שהקובץ הגיע לצוות, שיבדוק ויעדכן. אף פעם לא להגיד שהתשלום הגיע או עבר.',
  proof_in_review: 'להגיד שהצוות בודק את התשלום ויעדכן. אף פעם לא להגיד שהוא הגיע או עבר.',
  remind_to_sign: 'להזכיר שכדי לשמור את המועד צריך עוד למלא הצהרת בריאות. הקישור מתחת.',
  form_by_other: 'להגיד שזה בסדר: את הצהרת הבריאות ממלא מי שמקעקע, אז אפשר להעביר לו את הקישור (מתחת), ושהתור נשמר עד שההצהרה תגיע.',
  sign_form_first: 'אחרי התשובה, להזכיר בעדינות שכדי לשמור את המועד צריך עוד למלא את הצהרת הבריאות (הקישור מתחת), ולבקש למלא אותה עכשיו.',
  form_not_received: 'להגיד שהצהרת הבריאות עוד לא הגיעה לסטודיו, ולבקש למלא דרך הקישור שמתחת.',
  cancel_or_move: 'להגיד שאתה מבין, ולשאול אם לבטל את התור או למצוא מועד אחר.',
  offer_next_session: 'לקבל בחום לקוח חוזר, להזכיר את הפרויקט והמקעקע מהעובדות, ולשאול אם לקבוע את הסשן הבא (כן או לא).',
  offer_next_session_healed: 'לשאול בחום איך הקעקוע החלים, להזכיר את הפרויקט והמקעקע מהעובדות, ולשאול אם לקבוע עכשיו את הסשן הבא (כן או לא).',
  offer_resume: 'לקבל בחזרה בחום, להזכיר מה התחיל לקבוע בפעם הקודמת (העובדות), ולשאול אם להמשיך משם (כן) או להתחיל מחדש (לא).',
  waitlist_joined: 'להגיד שהוא ברשימת ההמתנה למועד שבעובדות, מה המקום שלו בתור, ושתכתוב לו אם יתפנה. אם בעובדות יש תור קיים שנשאר, לומר שהוא נשאר בינתיים.',
  waitlist_place: 'להגיד מה המקום הנוכחי שלו ברשימת ההמתנה.',
  waitlist_offer: 'להגיד שהתפנה מועד (המועד והמקעקע בעובדות), שהוא שמור לו לזמן קצר, ולשאול אם רוצה אותו (כן או לא). כשבעובדות יש "המועד שביקש", לומר שהתפנה מועד קרוב למה שביקש, לא שזה בדיוק המועד שחיכה לו.',
  waitlist_moved: 'להגיד שהתור עבר למועד שבעובדות.',
  waitlist_left: 'לאשר שהוצאת אותו מרשימת ההמתנה.',
  waitlist_declined:
    'להגיד בקצרה שהבנת שהמועד שהתפנה לא מתאים לו, ושהוא כבר לא ברשימת ההמתנה. אם בעובדות יש תור קיים, לומר שהוא נשאר כמו שהוא. לומר שאפשר לבקש להיכנס שוב לרשימה מתי שרוצים. לא לשאול שום דבר ולא להגיד שהרשימה נשארת.',
  waitlist_removed: 'להגיד בעדינות שכיוון שההצעות האחרונות לא נענו, הוא כבר לא ברשימת ההמתנה, ואפשר לבקש שוב מתי שרוצים.',
  waitlist_expired: 'להגיד שתקופת ההמתנה נגמרה בלי שהתפנה מקום, ולהציע לעזור למצוא מועד אחר.',
  form_still_valid: 'להגיד שהצהרת הבריאות שלו עוד בתוקף עד התאריך שבעובדות, אז אין צורך למלא שוב.',
  form_in_review: 'להודות על מילוי הצהרת הבריאות ולהגיד שהסטודיו יעבור עליה ויחזור אליו. בלי שום דעה רפואית.',
  reference_saved: 'להודות על התמונה ולהגיד ששמרת אותה עם הבקשה בשביל המקעקע.',
  nudge: 'להזכיר בעדינות שאתה מחכה לתשובה כדי להמשיך בקביעה, בלי לחץ.',
  artist_declined: 'להגיד בנימוס שהמקעקע הזה לא ייקח את העבודה הזאת, ולהציע לבחור מקעקע אחר (השמות מתחת).',
  other_person: 'להגיד שתור לקבוצה מסדרים עם הסטודיו ישירות, ושמישהו מהסטודיו יענה כאן בקרוב.',
  participant_queued: 'להגיד ברצינות ובקצרה שרשמת שצריך לקבוע גם בשביל האדם שבעובדות, ושקודם מסיימים את הבקשה הפתוחה ואז עוברים אליו. אם יש שאלה פתוחה בעובדות, לחזור עליה בסוף.',
  participant_next: 'להגיד שעכשיו עוברים לקביעה בשביל האדם שבעובדות (משפט קצר אחד), ומיד אחריו לשאול את השאלה הבאה.',
};

/** A question the phraser told the customer the studio will get back to them on (BC-087): what staff must answer. */
export const parkedMarkSchema = z.object({ question: z.string(), topic: z.enum(PHRASER_TOPICS) });
export type ParkedMark = z.infer<typeof parkedMarkSchema>;

/** The phraser's answer (prompts/phraser.md, "הפלט"): its message, and the questions it passed to staff (at most two). */
export const phraserOutputSchema = z.object({
  message: z.string(),
  parked: z.array(parkedMarkSchema).max(2).nullable(),
});
export type PhraserOutput = z.infer<typeof phraserOutputSchema>;

/** One line of the conversation, as the phraser reads it. */
export type PhraserTurn = ChatLine;

const WHO: Record<ChatLine['from'], string> = { customer: 'לקוח', bot: 'אתה', staff: 'צוות' };

export interface PhraserInput {
  customerName: string | null;
  /** From the customer's own Hebrew (the interpreter), never guessed from the name. */
  gender: 'female' | 'male' | null;
  firstReply: boolean;
  history: readonly ChatLine[];
  /** BC-097: the booking as it stands after this turn, one fact a line. */
  booking?: readonly string[];
}

/** The user message of the phraser: the conversation, who the customer is, the goals with their facts, and what code adds. */
export function buildPhraserInput(parts: readonly ReplyPart[], input: PhraserInput): string {
  const says = parts.flatMap((p) => (p.kind === 'say' ? [p] : []));
  const appended = parts.flatMap((p) => (p.kind === 'fixed' ? [p.text] : []));
  const goals = says
    .map((p, i) => `<goal n="${i + 1}">\n${SAY_INSTRUCTIONS[p.what]}${p.facts.length ? `\n<facts>\n${p.facts.map(escapeText).join('\n')}\n</facts>` : ''}\n</goal>`)
    .join('\n');
  const address = input.gender === 'female' ? 'אישה' : input.gender === 'male' ? 'גבר' : 'לא ידוע (ניסוח שמתאים לשניהם)';
  const opening = input.firstReply ? 'זו ההודעה הראשונה שלך בשיחה: שלום קצר עם השם, ואז לעניין.' : 'השיחה כבר באמצע: בלי שלום ובלי שם.';
  return [
    input.history.length ? `<conversation>\n${input.history.map((h) => `${sentAt(h.at)}${WHO[h.from]}: ${escapeText(h.text.slice(0, 400))}`).join('\n')}\n</conversation>` : '',
    input.booking?.length ? `<booking>\n${input.booking.map(escapeText).join('\n')}\n</booking>` : '',
    `<customer>\nשם: ${input.customerName ? escapeText(input.customerName) : 'לא ידוע'}\nפנייה: ${address}\n${opening}\n</customer>`,
    `<goals>\n${goals}\n</goals>`,
    appended.length ? `<appended>\n${appended.map(escapeText).join('\n\n')}\n</appended>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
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
