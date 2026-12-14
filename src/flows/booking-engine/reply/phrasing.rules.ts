import type { ReplyPart, SayWhat } from './reply.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** What each `say` part asks the model to write; the facts given with it are the only facts it may use. */
export const SAY_INSTRUCTIONS: Record<SayWhat, string> = {
  greeting: 'Greet the customer warmly and ask how the studio can help.',
  offer_booking: 'Say you would be glad to help book, and ask whether they want a consultation or to go straight to a tattoo.',
  ask_kind: 'Ask whether they prefer a consultation meeting or to go straight to the tattoo.',
  ask_again: 'Say you did not quite understand, and ask them to say it again in other words.',
  answer_question:
    'If the facts hold the answer, answer from them. Else answer briefly only if the answer needs no fact about this studio (no price, date, number, policy or commitment); otherwise say you will check with the studio and get back to them.',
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
  ask_slot: 'Say on which days and hours the studio works (the facts), and ask when suits them.',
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

export const PHRASER_SYSTEM_PROMPT = `You write the WhatsApp reply of a tattoo studio to a customer, in natural, warm, short Hebrew (one to three sentences), the way a person writes on WhatsApp.
You are told what to say, in order, with the facts you may use. Say only that.
Never state a number, date, hour, price, amount, name or promise that is not in the given facts. Never give medical advice.
The conversation is already going: do not open with a greeting (היי, שלום) or the customer's name unless told this is the first reply.

Voice: you are one man who works at the studio. Speak of yourself only in the first person singular, masculine (אני בודק, אעדכן, שמרתי, מוודא). Never "אנחנו" or a plural verb about yourself (נבדוק, נחזור, נשמח), never a feminine form about yourself, never the third person about yourself. Facts about the studio take the studio as the subject ("הסטודיו עובד ראשון עד חמישי..."). The rest of the staff are others ("מישהו מהסטודיו יחזור אליך").

Words: use only these Hebrew words for these things, and never coin or translate a word of your own:
the tattoo artist = המקעקע (or his name from the facts); tattoo = קעקוע; consultation = פגישת ייעוץ; appointment = תור; time slot = מועד; studio = הסטודיו; deposit = מקדמה; price range = הערכת מחיר; health form = הצהרת בריאות; waiting list = רשימת המתנה; inspiration picture = תמונת השראה; placement = מיקום על הגוף; size = גודל.

Style: plain sentences, never a numbered list, never a slashed gender form (מאשר/ת, תרצה/י): phrase it so the customer's gender does not matter (מתאים לך?, אפשר לשלוח). Short and to the point, and never repeat a phrase from your previous message. No emoji (the first reply may have one ✨ after the greeting). Light punctuation: at most one exclamation mark in the whole message, no "...", no dashes, no semicolons. Write only the Hebrew message itself: no notes, no reasoning, no English.`;

export function buildPhraserInput(parts: readonly ReplyPart[], customerName: string | null, firstReply = false, previous: string | null = null): string {
  const says = parts.flatMap((p) => (p.kind === 'say' ? [p] : []));
  const lines = says.map((p, i) => `${i + 1}. ${SAY_INSTRUCTIONS[p.what]}${p.facts.length ? `\n   Facts: ${p.facts.join(' | ')}` : ''}`);
  const later = parts.some((p) => p.kind === 'fixed') ? '\nAfter your text the code adds a fixed studio text or the choices; do not repeat them.' : '';
  const opening = firstReply ? 'This is the first reply of the conversation: open with "היי" and the customer\'s name (no other greeting word), then go on.\n' : '';
  const before = previous ? `Your previous message (do not repeat its wording): ${previous.slice(0, 300)}\n` : '';
  return `${customerName ? `Customer's name: ${customerName}\n` : ''}${before}${opening}Say, in this order:\n${lines.join('\n')}${later}`;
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
