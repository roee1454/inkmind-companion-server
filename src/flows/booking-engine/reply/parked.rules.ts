import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { parkVerdict } from '../../../domain/conversations/parked-questions/parked-questions.rules.js';
import type { ParkedQuestionTopic } from '../../../generated/prisma/enums.js';
import { OPEN_QUESTION, slotLabel } from '../turn/question.rules.js';
import type { ParkedMark } from './phrasing.rules.js';
import type { ReplyInput } from './reply.rules.js';

// BC-087: a question the bot cannot answer is passed to staff, and the reply goes back to the booking.

/** Said as written when the phraser passed a question on but its text does not tell the customer. */
export const PARKED_ACK = 'את זה אני שואל בסטודיו, יכתבו לך פה';

/**
 * Words of a phrased answer that promise to check with the studio, which only staff can keep. The phraser flags it
 * itself (`needsStaff`); this catches a promise it forgot to flag (B-08).
 */
export const WILL_CHECK = /אבדוק|אברר|אשאל|אחזור אלי|בודק (?:את (?:זה|זאת) )?(?:עם|מול)|אעביר (?:את )?(?:זה|השאלה|לצוות|לסטודיו)|העברתי (?:את (?:זה|השאלה) )?לצוות|מעביר את (?:זה|השאלה)|יחזור אלי|יחזרו אלי|יענה לך|יענו לך|יכתבו לך|(?<!\p{L}|אתה )ו?(?:שואל|מברר)(?!\p{L})/u;

/** BC-184: "I'm telling Maya", said to a customer who writes that they are late: they were told, so `PARKED_ACK` is not added. */
export const PASSED_ON = /(?<!\p{L})(?:אומר ל(?!ך|כם|כן)\p{L}|מעביר )/u;

/**
 * BC-181: said to the model before a question goes to staff, since they answer for it: most of what it passed on was
 * already in what it was given.
 */
export function lookAgain(questions: readonly string[]): string {
  return [
    `עוד לא שלחת. כתבת שאתה שואל בסטודיו${questions.length ? ` על: ${questions.join(' / ')}` : ''}. לפני שמטריחים את הצוות, תבדוק שוב:`,
    'התשובה כתובה ב־<facts>, ב־<studio_context> או ב־<booking>, או שזו שאלה כללית על קעקועים: תענה עליה, בלי לומר שאתה שואל או בודק, ו־parked הוא null.',
    'לא ברור מה הלקוח שואל: תשאל אותו למה הוא מתכוון, ו־parked הוא null.',
    'הלקוח הודיע על משהו שהצוות צריך לדעת, כמו איחור: זה נשאר כמו שכתבת, גם ב־parked.',
    'שאלה על הסטודיו שהתשובה לה לא כתובה: תכתוב שוב שאתה שואל ושיכתבו לו פה, ותרשום אותה ב־parked. לא מנחשים.',
  ].join('\n');
}

/** BC-181: the same for a price, which is never a question for staff. */
export const PRICE_LOOK_AGAIN =
  'עוד לא שלחת. כתבת שאתה שואל או בודק מחיר, ומחיר לא שואלים בסטודיו. תכתוב שוב בלי זה: המקעקע נותן הערכה אחרי שהוא רואה מה, איפה ובאיזה גודל, ואם חסר משהו מאלה, תבקש אותו. parked הוא null.';

/** BC-181: the price answer in code's words, when the model promised to check twice. */
export function priceAnswer(request: ReplyInput['request']): string {
  if (request?.estimate && request.estimate.priceMin !== null) return `ההערכה של המקעקע היא ${request.estimate.priceMin}-${request.estimate.priceMax} ₪`;
  const missing = !request || request.missing.includes('תיאור') ? ' מה הרעיון?' : request.missing.length ? ` חסר לי רק: ${request.missing.join(', ')}` : '';
  return `המחיר תלוי בקעקוע, והמקעקע נותן הערכה אחרי שהוא רואה מה, איפה ובאיזה גודל.${missing}`;
}

/** "אפשר להזיז את התור?" asks for the move or the cancel itself, which the booking rules do; about its money it is a real question. */
export function asksTheMoveItself(question: string): boolean {
  return /^(?:האם )?(?:אפשר|ניתן|יש אפשרות|אני יכולה?|אוכל|בקשה|רוצה)?\s*(?:בבקשה )?(?:להזיז|לבטל|לשנות|לדחות|להקדים|להחליף|להעביר|הזזת|ביטול|שינוי|דחיית|הקדמת)(?!\p{L})/u.test(question.trim()) && !/מקדמ|כסף|תשלום|לשלם|עולה|עלות|קנס|החזר|מחיר/u.test(question);
}

/** What the bot already passed on and has no answer for yet: said as "still with the team", never promised again. */
export function alreadyParkedFacts(open: readonly { question: string }[]): string[] {
  return open.map((q) => `כבר העברת לצוות ועוד אין תשובה: ${q.question}`);
}

/**
 * Where the booking stands after an answer to a question asked mid-booking, or once staff give it back (BC-180): its open question, or what is
 * missing, or what it waits for. Null with nothing open (the offer to book covers that) or nothing to go back to.
 * Words of a wait never sound like "will get back to you", which reads as a promise to check (`WILL_CHECK`).
 */
export function resumeFacts(question: BotQuestion | null, request: ReplyInput['request']): string[] | null {
  if (question) {
    const slot = question.kind === 'confirm_slot' && request?.proposedStart ? [`המועד: ${slotLabel(request.proposedStart)}`] : [];
    return [`השאלה הפתוחה: ${OPEN_QUESTION[question.kind]}`, ...slot];
  }
  switch (request?.state) {
    case 'collecting_details':
      return request.missing.length ? [`חסר: ${request.missing.join(', ')}`] : null;
    case 'choosing_slot':
      return ['חסר: איזה יום ושעה מתאימים', ...(request.artistHours ? [`הימים והשעות של ${request.artistName ?? 'המקעקע'}: ${request.artistHours}`] : [])];
    case 'awaiting_estimate':
      return [`${request.artistName ?? 'המקעקע'} עובר על הפרטים, ואעדכן כשתהיה הערכה (בלי שאלה)`];
    case 'awaiting_staff':
      return ['המועד אצל הצוות לאישור, ואעדכן (בלי שאלה)'];
    default:
      return null;
  }
}

/**
 * The questions to pass on. Price and private data are never parked; when the text still promised an answer on one,
 * staff get it as `other` so the promise is kept. A promise with no mark is caught by its words (`promisedWords`):
 * with parking on it needs a question the customer asked, so the bot's own "I'll update you" makes no task.
 */
export function parkedOf(marks: readonly ParkedMark[], ctx: { promisedWords: boolean; asked: readonly string[]; park: boolean }): ParkedMark[] {
  const kept = marks
    .filter((m) => m.question.trim())
    .flatMap((m): ParkedMark[] => (parkVerdict(m.topic).do !== 'drop' ? [m] : ctx.promisedWords ? [{ ...m, topic: 'other' }] : []));
  if (kept.length || !ctx.promisedWords) return kept.slice(0, 2);
  if (ctx.asked.length) return [{ question: ctx.asked.join(' / '), topic: 'other' }];
  return ctx.park ? [] : [{ question: 'שאלה של הלקוח', topic: 'other' }];
}

/** A question as it is saved for staff: only topics that are parked (a medical one is handed off before this). */
export interface ParkedAsk {
  question: string;
  topic: ParkedQuestionTopic;
}

export function parkable(marks: readonly ParkedMark[]): ParkedAsk[] {
  return marks.flatMap((m) => {
    const v = parkVerdict(m.topic);
    return v.do === 'park' ? [{ question: m.question.trim(), topic: v.topic }] : [];
  });
}
