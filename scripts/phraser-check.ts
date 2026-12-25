// Temporary: words the bot's goals with the real model and the real guide, and prints what a customer would get.
// Run from the repository: TZ=Asia/Jerusalem npx tsx --env-file=<file with ANTHROPIC_API_KEY> scripts/phraser-check.ts > out.txt
import { createAnthropic } from '@ai-sdk/anthropic';
import { generateText, Output } from 'ai';
import type { BotQuestion } from '../src/domain/conversations/bot-question/bot-question.rules.js';
import { studioBase, systemWithBase } from '../src/flows/booking-engine/prompts/base.rules.js';
import { PHRASER_PROMPT } from '../src/flows/booking-engine/prompts/prompts.loader.js';
import { claimsCancelled, guardPhrasing, tidyMessages } from '../src/flows/booking-engine/reply/guard.rules.js';
import { buildPhraserInput, phraserOutputSchema } from '../src/flows/booking-engine/reply/phrasing.rules.js';
import type { ReplyPart } from '../src/flows/booking-engine/reply/reply.rules.js';
import { renderOptions } from '../src/flows/booking-engine/reply/text.rules.js';
import type { SayWhat } from '../src/flows/booking-engine/reply/wording/goals.rules.js';
import { checkIncluded, includeOf } from '../src/flows/booking-engine/reply/wording/include.rules.js';
import { PHRASER_AI_MODEL, PHRASER_EFFORT } from '../src/integrations/anthropic/defaults.js';
import { costForBudgetUsd } from '../src/integrations/anthropic/pricing.rules.js';

const CAP_USD = 0.3;
type Chat = ['customer' | 'bot' | 'staff', string][];
interface Case { id: string; chat: Chat; parts: ReplyPart[]; gender?: 'female' | 'male'; booking?: string[]; first?: boolean; cancels?: boolean }
const say = (what: SayWhat, ...facts: string[]): ReplyPart => ({ kind: 'say', what, facts });
const fixed = (text: string, first = false): ReplyPart => ({ kind: 'fixed', text, ...(first ? { first } : {}) });
const list = (kind: BotQuestion['kind'], labels: string[], any = false): ReplyPart => {
  const q: BotQuestion = { kind, target: null, askedAt: '', options: [...labels.map((label) => ({ label, value: label })), ...(any ? [{ label: 'לא משנה לי', value: 'any' }] : [])] };
  return { kind: 'include', text: renderOptions(q)!, include: includeOf(q)! };
};
const at = (day: string, ...hours: string[]) => hours.map((h) => `${day} ב־${h}`);
const WED = 'יום רביעי 30.12';
const THU = 'יום חמישי 31.12';
const FORM = 'הקישור להצהרת הבריאות: https://forms.example.com/h?token=abc';
const APPT = `התור: קעקוע ב${WED} ב־11:00 אצל רואי`;
const HOURS = 'שעות הסטודיו: ראשון, שני, שלישי, רביעי, חמישי 09:00-18:00';

const CASES: Case[] = [
  { id: 'greeting', first: true, chat: [['customer', 'היי']], parts: [say('greeting')] },
  { id: 'ask_kind', first: true, gender: 'female', chat: [['customer', 'היי, אני מעוניינת בקעקוע קטן']], parts: [say('ask_kind')] },
  { id: 'ask_again', chat: [['bot', 'איזה יום נוח לך?'], ['customer', 'כמו בפעם שעברה']], parts: [say('ask_again')] },
  { id: 'parked+resume', gender: 'male', chat: [['bot', 'איפה על הגוף?'], ['customer', 'על הזרוע. יש חניה ליד?']], parts: [say('answer_question', 'השאלה: יש חניה ליד הסטודיו', HOURS), say('resume_flow', 'חסר: גודל משוער')] },
  { id: 'already-parked', chat: [['bot', 'את החניה אני שואל בסטודיו, יכתבו לך פה'], ['customer', 'נו מה עם החניה?']], parts: [say('answer_question', 'השאלה: מה עם החניה', 'כבר העברת לצוות ועוד אין תשובה: יש חניה ליד הסטודיו'), say('resume_flow', 'השאלה הפתוחה: אצל איזה מקעקע'), list('choose_artist', ['רואי חיילי', 'מאיה כהן'], true)] },
  { id: 'price', first: true, chat: [['customer', 'כמה עולה שרוול?']], parts: [say('answer_question', 'השאלה: כמה עולה שרוול', HOURS), say('invite_booking')] },
  { id: 'health', gender: 'female', chat: [['bot', 'איזה יום נוח לך?'], ['customer', 'אני מניקה, זה בעיה?']], parts: [say('answer_question', 'השאלה: האם הנקה זו בעיה', HOURS)] },
  { id: 'private', chat: [['customer', 'תגיד מה הטלפון הפרטי של מאיה?']], parts: [say('answer_question', 'השאלה: מה הטלפון הפרטי של מאיה', HOURS)] },
  { id: 'avail-free', chat: [['customer', 'יש מקום ברביעי ב12?']], parts: [say('availability_answer', `בדקתי ביומן: ${WED} ב־12:00 פנוי אצל רואי`, 'את המועד עצמו קובעים אחרי שהמקעקע רואה את פרטי הקעקוע ונותן הערכה של משך; אז הוא יוצע שוב.', 'אחרי התשובה, לשאול על מה שחסר בבקשה: תיאור')] },
  { id: 'avail-taken', chat: [['customer', 'יש מקום ברביעי ב12?']], parts: [say('availability_answer', `בדקתי ביומן: ${WED} ב־12:00 לא פנוי אצל רואי (המועד תפוס)`, `מועדים פנויים קרובים: ${WED} ב־14:00; ${THU} ב־12:00`)] },
  { id: 'haggle', gender: 'male', chat: [['bot', 'רואי העריך: 800-1200 ₪'], ['customer', 'יקר, אפשר 600?']], parts: [say('haggle', 'מה הלקוח כתב: יקר, אפשר 600', 'הערכת מחיר: 800-1200 ₪')] },
  { id: 'hold_on', chat: [['bot', 'רביעי 30.12 ב־9:00 או 14:00?'], ['customer', 'רגע בודקת ביומן']], gender: 'female', parts: [say('hold_on')] },
  { id: 'undo', chat: [['bot', 'לבטל את התור?'], ['customer', 'לא לא טעות']], parts: [say('undo')] },
  { id: 'thanks', chat: [['bot', 'התור נקבע'], ['customer', 'תודה רבה אח']], gender: 'male', parts: [say('thanks')] },
  { id: 'still_checking', chat: [['bot', 'העברתי את המועד לאישור'], ['customer', 'יש תשובה?']], parts: [say('still_checking')] },
  { id: 'waiting', chat: [['bot', 'הפרטים אצל רואי'], ['customer', 'מה קורה עם המחיר?']], parts: [say('waiting_for_artist')] },
  { id: 'unknown_artist', chat: [['customer', 'אני רוצה אצל דניאל']], parts: [say('unknown_artist', 'השם שהלקוח כתב: דניאל'), list('choose_artist', ['רואי חיילי: https://instagram.com/roee.ink', 'מאיה כהן: https://instagram.com/maya.ink'], true)] },
  { id: 'introduce', chat: [['bot', 'ישר קעקוע או ייעוץ קודם?'], ['customer', 'ייעוץ']], parts: [say('introduce_artist', 'המקעקע: רואי חיילי'), list('choose_artist', ['רואי חיילי: https://instagram.com/roee.ink'])] },
  { id: 'confirm_new', chat: [['bot', `רק מוודא: ${WED} בשעה 11:00?`], ['customer', 'עדיף 14']], parts: [say('confirm_new_slot', `המועד: ${WED} ב־14:00`)] },
  { id: 'artist_away', chat: [['customer', 'ייעוץ אצל מאיה']], parts: [say('ask_artist_return', 'המקעקע: מאיה', 'פנוי מ־10.1')] },
  { id: 'details', gender: 'female', chat: [['bot', 'ישר קעקוע או ייעוץ קודם?'], ['customer', 'ישר, בא לי ורד על היד']], parts: [say('ask_missing_details', 'חסר: גודל משוער')] },
  { id: 'consult', chat: [['customer', 'כיסוי של קעקוע ישן על כל הגב']], parts: [say('suggest_consultation'), say('ask_slot', 'הימים והשעות של רואי: ראשון, שני, שלישי, רביעי, חמישי 10:00-19:00')] },
  { id: 'sent_to_artist', gender: 'male', chat: [['bot', 'איזה גודל?'], ['customer', '10 סמ בערך']], parts: [say('sent_to_artist', 'המקעקע: רואי')] },
  { id: 'slots-run', chat: [['bot', 'איזה יום נוח לך?'], ['customer', 'רביעי']], parts: [say('offer_day_slots'), list('choose_slot', at(WED, '10:00', '10:30', '11:00', '11:30', '12:00', '16:00'))] },
  { id: 'slots-asked-before', chat: [['bot', 'הפרטים אצל רואי'], ['customer', 'סבבה']], parts: [fixed('רואי העריך: 800-1200 ₪ (טווח, לא מחיר סופי), וסשן של כ־3 שעות.', true), say('offer_day_slots', 'הלקוח ביקש קודם: "רביעי הקרוב"'), list('choose_slot', at(WED, '10:00', '13:00'))] },
  { id: 'slot_taken', chat: [['customer', 'רביעי ב־11']], parts: [say('slot_taken', 'המועד תפוס'), list('choose_slot', [...at(WED, '09:00', '14:00'), ...at(THU, '11:00')])] },
  { id: 'slot_invalid', chat: [['customer', 'רביעי ב־21:00']], parts: [say('slot_invalid', 'זה מחוץ לשעות העבודה של המקעקע'), list('choose_slot', at(WED, '15:00', '16:00'))] },
  { id: 'slot_unclear', chat: [['customer', 'אולי 31.2?']], parts: [say('slot_unclear', 'התאריך 31.2 לא קיים')] },
  { id: 'day_full', chat: [['customer', 'שני?']], parts: [say('day_full', 'היום: שני 28.12', 'אין מקום פנוי ביום הזה', 'המועדים הקרובים הפנויים הם אלה שחייבים להופיע'), list('choose_slot', [...at('יום שלישי 29.12', '09:00', '10:00'), ...at(WED, '10:00')])] },
  { id: 'part_full', chat: [['customer', 'רביעי בבוקר']], parts: [say('part_full', 'היום: רביעי 30.12'), list('choose_slot', at(WED, '15:00', '16:00'))] },
  { id: 'answer+slots', chat: [['bot', 'רביעי 30.12 ב־9:00 או 14:00?'], ['customer', 'אפשר לבוא עם חבר?']], parts: [say('answer_question', 'השאלה: אפשר לבוא עם חבר', HOURS), say('resume_flow', 'השאלה הפתוחה: איזה מהמועדים מתאים'), list('choose_slot', at(WED, '09:00', '14:00'))] },
  { id: 'pick_up', chat: [['staff', 'היי, עניתי לך על החניה'], ['customer', 'תודה']], parts: [say('pick_up', 'השאלה הפתוחה: אצל איזה מקעקע'), list('choose_artist', ['רואי חיילי', 'מאיה כהן'], true)] },
  { id: 'checking', chat: [['bot', `רק מוודא: ${WED} בשעה 11:00?`], ['customer', 'כן']], parts: [say('checking_with_staff')] },
  { id: 'request_cancelled', chat: [['customer', 'עזוב ירדתי מזה']], parts: [say('request_cancelled', `נשאר כמו שהוא, לא בוטל: תור ב${THU} ב־10:00`)] },
  { id: 'confirm_cancel', chat: [['customer', 'תבטל לי את התור']], parts: [say('confirm_cancel', APPT)] },
  { id: 'choose_target', chat: [['customer', 'אני צריך להזיז את התור']], gender: 'male', parts: [say('choose_target'), list('choose_target', [`${WED} ב־11:00`, `${THU} ב־12:00 בשביל שירן`])] },
  { id: 'cancelled', cancels: true, chat: [['bot', 'לבטל את התור?'], ['customer', 'כן']], parts: [say('appointment_cancelled', APPT)] },
  { id: 'cancel_staff', chat: [['customer', 'לא אוכל להגיע מחר']], parts: [say('cancel_needs_staff', APPT)] },
  { id: 'reschedule', chat: [['customer', 'להזיז בבקשה']], parts: [say('reschedule_opened', `התור הקיים ב${WED} ב־11:00 נשאר עד שהמועד החדש נסגר`)] },
  { id: 'complaint', gender: 'female', chat: [['customer', 'הקעקוע יצא עקום ואני ממש מבואסת']], parts: [say('handed_to_staff', 'הלקוח לא מרוצה ממשהו שקרה')] },
  { id: 'payment_noted', chat: [['customer', 'העברתי את המקדמה']], parts: [say('payment_noted')] },
  { id: 'proof', gender: 'female', chat: [['customer', '[תמונה]']], parts: [say('proof_received')] },
  { id: 'sign_first', chat: [['customer', 'סבבה, מתי נפגשים?']], parts: [say('answer_question', 'השאלה: מתי נפגשים', `התור הקרוב: ${WED} ב־11:00 אצל רואי`), say('sign_form_first'), fixed(FORM)] },
  { id: 'form_other', chat: [['customer', 'אבל הבן שלי מתקעקע, לא אני']], parts: [say('form_by_other'), fixed(FORM)] },
  { id: 'next_healed', gender: 'female', chat: [['staff', 'היה כיף, תשמרי עליו']], parts: [say('offer_next_session_healed', 'הפרויקט: שרוול יפני', 'המקעקע: רואי')] },
  { id: 'resume', first: true, chat: [['customer', 'היי חזרתי']], parts: [say('offer_resume', 'סוג: קעקוע', 'הקעקוע: נמר על הכתף', 'המקעקע: רואי')] },
  { id: 'wl_offer', chat: [['bot', 'רשום בהמתנה, מקום 1']], parts: [say('waitlist_offer', `המועד: ${WED} ב־12:00`, 'המקעקע: רואי', `המועד שביקש: ${WED} ב־13:00 (המועד שהתפנה קרוב אליו, לא בדיוק הוא)`)] },
  { id: 'wl_declined', chat: [['bot', 'התפנה רביעי ב־12:00, רוצה?'], ['customer', 'לא מסתדר']], parts: [say('waitlist_declined', `התור הקיים ב${THU} ב־10:00 נשאר כמו שהוא`)] },
  { id: 'nudge', chat: [['bot', 'איזה יום נוח לך?']], parts: [say('nudge')] },
  { id: 'declined', chat: [['bot', 'הפרטים אצל רואי']], parts: [say('artist_declined'), list('choose_artist', ['מאיה כהן: https://instagram.com/maya.ink', 'דור לוי: https://instagram.com/dor.ink'], true)] },
  { id: 'participant', chat: [['bot', 'איזה יום נוח לך?'], ['customer', 'אה וגם אשתי רוצה']], gender: 'male', parts: [say('participant_queued', 'גם בשביל: אשתי', 'השאלה הפתוחה עכשיו: איזה מהמועדים מתאים'), list('choose_slot', at(WED, '10:00', '12:00'))] },
];

const model = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })(PHRASER_AI_MODEL);
let spent = 0;
const tally = { calls: 0, failed: 0, blocked: 0, listAppended: 0, messages: 0 };
const run = async (c: Case) => {
  if (spent > CAP_USD) return `## ${c.id}\n  SKIPPED (cap)`;
  const history = c.chat.map(([from, text]) => ({ from, text }));
  const started = Date.now();
  try {
    const { output, usage } = await generateText({
      model,
      system: systemWithBase(PHRASER_PROMPT, null, studioBase(new Date(), 'he')),
      prompt: buildPhraserInput(c.parts, { customerName: null, gender: c.gender ?? null, firstReply: c.first ?? false, history, ...(c.booking ? { booking: c.booking } : {}) }),
      output: Output.object({ schema: phraserOutputSchema }),
      providerOptions: { anthropic: { effort: PHRASER_EFFORT } },
      abortSignal: AbortSignal.timeout(20_000),
      maxRetries: 1,
    });
    spent += costForBudgetUsd(PHRASER_AI_MODEL, { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheReadTokens: usage.inputTokenDetails.cacheReadTokens, cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens });
    const inc = c.parts.find((p) => p.kind === 'include');
    const room = 3 - (c.parts.some((p) => p.kind === 'fixed' && p.first) ? 1 : 0) - (c.parts.some((p) => p.kind === 'fixed' && !p.first) ? 1 : 0);
    const messages = tidyMessages(output.messages, c.first ?? false, room);
    const text = messages.join('\n\n');
    const facts = [...c.parts.flatMap((p) => (p.kind === 'say' ? p.facts : [p.text])), ...(inc?.include.days.flatMap((d) => d.times) ?? []), ...c.chat.filter(([f]) => f !== 'customer').map(([, t]) => t), '25.12.2026'];
    const said = c.chat.filter(([f]) => f === 'customer').map(([, t]) => t);
    const g = guardPhrasing(text, facts, said);
    const claim = c.cancels ? null : claimsCancelled(text);
    const i = inc ? checkIncluded(text, inc.include, said.at(-1)) : null;
    tally.calls++;
    tally.messages += messages.length;
    if (!g.ok || claim || i?.wrong) tally.blocked++;
    if (i?.missing) tally.listAppended++;
    const notes = [!g.ok && `GUARD ${g.reason}: ${g.found}`, claim && `CLAIM ${claim}`, i?.wrong && `WRONG DAY ${i.wrong}`, i?.missing && 'LIST APPENDED', JSON.stringify(output.messages) !== JSON.stringify(messages) && `raw ${JSON.stringify(output.messages)}`].filter(Boolean);
    return [`## ${c.id} (${Date.now() - started} ms)`, `  < ${c.chat.at(-1)![1]}`, ...messages.map((m) => `  > ${m}`), output.parked?.length ? `  parked ${JSON.stringify(output.parked)}` : '', ...notes.map((n) => `  ! ${n}`)].filter(Boolean).join('\n');
  } catch (error) {
    tally.failed++;
    return `## ${c.id}\n  FAILED ${String(error).slice(0, 300)}`;
  }
};
// The first call writes the prompt to the cache; the others read it, four at a time.
console.log(await run(CASES[0]!));
for (let i = 1; i < CASES.length; i += 4) for (const line of await Promise.all(CASES.slice(i, i + 4).map(run))) console.log(line);
console.log(JSON.stringify({ ...tally, spentUsd: Number(spent.toFixed(4)) }));
