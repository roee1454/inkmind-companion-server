// Writes cases.json: the same conversations as today's phraser input and as the new guide's input.
// Run: TZ=Asia/Jerusalem npx tsx scripts/phraser-compare/build.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { buildPhraserInput } from '../../src/flows/booking-engine/reply/phrasing.rules.js';
import type {
  ReplyPart,
  SayWhat,
} from '../../src/flows/booking-engine/reply/reply.rules.js';
import {
  escapeText,
  sentAt,
  type ChatLine,
} from '../../src/flows/booking-engine/interpret/interpretation.rules.js';
import { studioBase } from '../../src/flows/booking-engine/prompts/base.rules.js';
import { PHRASER_PROMPT } from '../../src/flows/booking-engine/prompts/prompts.loader.js';

const here = (f: string) => new URL(`./${f}`, import.meta.url);
const read = (f: string) => readFileSync(here(f), 'utf8').trim();
const NEW_PROMPT = read('guide.md').replace('{{voice}}', () =>
  read('voice.md'),
);
const NOW = new Date('2026-12-25T11:00:00+02:00');

/** The goals in the new guide's wording, for the ones the cases use. */
const GOALS: Partial<Record<SayWhat, string>> = {
  ask_kind: 'לשאול: ישר תור לקעקוע, או ייעוץ קודם?',
  answer_question: 'לענות על השאלה.',
  resume_flow: 'לשאול את מה שעוד חסר.',
  ask_missing_details: 'לשאול את מה שחסר. אפשר גם לבקש תמונה.',
  sent_to_artist:
    'הפרטים עברו למקעקע. כשתהיה ממנו הערכה של מחיר וזמן, תכתוב כאן.',
  list_artists: 'לשאול אצל מי. אפשר גם אצל מי שפנוי.',
  artist_declined: 'המקעקע שביקשו לא לוקח את העבודה הזאת. להגיד מי כן.',
  offer_day_slots: 'להגיד מה פנוי.',
  slot_taken: 'המועד נתפס בינתיים. להגיד מה כן פנוי.',
  slot_invalid: 'המועד הזה לא אפשרי. להגיד למה בכמה מילים, ומה כן פנוי.',
  day_full: 'היום הזה מלא. להגיד מה הכי קרוב.',
  haggle:
    'המחיר נקבע לפי העבודה, ואתה לא יכול להוריד אותו. עבודה קטנה או פשוטה יותר עולה פחות.',
  handed_to_staff: 'מישהו מהסטודיו יכתוב לו פה על זה.',
  cancel_or_move: 'לשאול: לבטל או להזיז?',
  appointment_cancelled: 'התור בוטל.',
  waitlist_joined:
    'הלקוח ברשימת ההמתנה. להגיד מה המקום בתור, ושתכתוב אם יתפנה.',
  thanks: 'לענות לו. אין מה לשאול.',
  proof_received: 'הצילום הגיע. הצוות בודק את התשלום, ותעדכן.',
  offer_next_session_healed: 'לשאול איך הקעקוע החלים, ואם לקבוע את הסשן הבא.',
  still_checking: 'עוד אין תשובה מהסטודיו.',
};

interface Case {
  id: string;
  title: string;
  name: string | null;
  gender: 'female' | 'male' | null;
  first?: boolean;
  chat: [ChatLine['from'], string][];
  booking?: string[];
  parts: ReplyPart[];
  /** What the new message weaves in instead of a fixed line under it. */
  include?: string[];
}
const say = (what: SayWhat, ...facts: string[]): ReplyPart => ({
  kind: 'say',
  what,
  facts,
});
const fixed = (text: string): ReplyPart => ({ kind: 'fixed', text });
const HOURS =
  'שעות הסטודיו: ראשון, שני, שלישי, רביעי, חמישי 09:00-18:00; שישי 09:00-14:00';

const CASES: Case[] = [
  {
    id: 'open',
    title: 'פתיחה',
    name: 'Roee',
    gender: null,
    first: true,
    chat: [
      ['customer', 'מה המצב'],
      ['customer', 'אני רוצה לעשות קעקוע עם רואי'],
    ],
    booking: ['המקעקע: רואי חיילי'],
    parts: [say('ask_kind')],
  },
  {
    id: 'address',
    title: 'שאלה באמצע ההזמנה',
    name: 'דניאל',
    gender: 'male',
    chat: [
      ['customer', 'היי, בא לי לעשות קעקוע אצל רואי'],
      ['bot', 'היי, ייעוץ קודם או ישר לקעקוע?'],
      ['customer', 'ישר קעקוע. איפה אתם נמצאים אגב?'],
    ],
    booking: [
      'סוג: קעקוע',
      'המקעקע: רואי חיילי',
      'חסר: תיאור, מיקום בגוף, גודל משוער',
    ],
    parts: [
      say('answer_question', 'השאלה: איפה הסטודיו נמצא', HOURS),
      say('ask_missing_details', 'חסר: תיאור, מיקום בגוף, גודל משוער'),
    ],
  },
  {
    id: 'size',
    title: 'לא יודעת איזה גודל',
    name: 'יעל',
    gender: 'female',
    chat: [
      ['customer', 'רוצה ירח עם גלים על האמה, אצל רואי. בלי ייעוץ'],
      ['bot', 'באיזה גודל בערך?'],
      ['customer', 'וואלה לא יודעת איזה גודל'],
    ],
    booking: [
      'סוג: קעקוע',
      'המקעקע: רואי חיילי',
      'הקעקוע: ירח עם גלים',
      'מיקום: אמה',
    ],
    parts: [say('sent_to_artist', 'האמן: רואי חיילי')],
  },
  {
    id: 'picture',
    title: 'שלח תמונה',
    name: 'אורי',
    gender: 'male',
    chat: [
      ['customer', 'אני רוצה נמר על הכתף'],
      ['bot', 'יש לך תמונה של משהו בסגנון?'],
      ['customer', '[תמונה] משהו כזה, שחור אפור'],
    ],
    booking: [
      'סוג: קעקוע',
      'המקעקע: רואי חיילי',
      'הקעקוע: נמר, שחור אפור',
      'מיקום: כתף',
      'חסר: גודל משוער',
    ],
    parts: [
      say(
        'ask_missing_details',
        'חסר: גודל משוער',
        'הלקוח שלח תמונות השראה, אז כנראה יש לו רעיון ברור',
      ),
    ],
  },
  {
    id: 'artists',
    title: 'בחירת מקעקע',
    name: 'נועה',
    gender: 'female',
    chat: [
      ['customer', 'אפשר לקבוע ייעוץ? אני רוצה משהו לזכר סבתא שלי'],
      ['bot', 'היי, מה הרעיון?'],
      ['customer', 'פרח שהיא אהבה, עם התאריך. עדיין לא סגורה על זה'],
    ],
    booking: ['סוג: פגישת ייעוץ', 'הקעקוע: פרח ותאריך לזכר סבתא'],
    parts: [
      say('list_artists'),
      fixed(
        'המקעקעים בסטודיו: רואי חיילי: https://instagram.com/roee.ink או דור חיילי: https://instagram.com/dor.ink. ואם לא משנה לך, אקבע אצל מי שפנוי.',
      ),
    ],
    include: [
      'רואי חיילי: https://instagram.com/roee.ink',
      'דור חיילי: https://instagram.com/dor.ink',
    ],
  },
  {
    id: 'declined',
    title: 'המקעקע לא לוקח את העבודה',
    name: 'תומר',
    gender: 'male',
    chat: [
      ['customer', 'פורטרט של הכלב שלי על השוק, אצל רואי'],
      ['bot', 'העברתי לרואי, אעדכן כשיש הערכה'],
      ['customer', 'תודה'],
    ],
    booking: ['סוג: קעקוע', 'הקעקוע: פורטרט של כלב', 'מיקום: שוק'],
    parts: [
      say('artist_declined', 'המקעקע שביקש: רואי חיילי'),
      fixed('העבודות של דור חיילי: https://instagram.com/dor.ink'),
    ],
    include: ['דור חיילי: https://instagram.com/dor.ink'],
  },
  {
    id: 'slots',
    title: 'שעות פנויות',
    name: 'מיכל',
    gender: 'female',
    chat: [
      ['bot', 'רואי העריך 700-900 ₪, סשן של שעתיים. איזה יום נוח לך?'],
      ['customer', 'רביעי אחרי העבודה? או מה שיש'],
    ],
    booking: ['סוג: קעקוע', 'המקעקע: רואי חיילי', 'הערכה: 700-900 ₪, 120 דקות'],
    parts: [
      say('offer_day_slots'),
      fixed('יש מקום ביום רביעי 30.12 ב־09:00, ב־10:00 או ב־14:00'),
    ],
    include: ['יום רביעי 30.12: 09:00, 10:00, 14:00'],
  },
  {
    id: 'taken',
    title: 'המועד נתפס ברגע האחרון',
    name: 'איתי',
    gender: 'male',
    chat: [
      [
        'bot',
        'רק מוודא: פגישת ייעוץ עם רואי חיילי, יום רביעי 30.12 בשעה 11:00. מתאים לך?',
      ],
      ['customer', 'כן מעולה סגור'],
    ],
    booking: ['סוג: פגישת ייעוץ', 'המקעקע: רואי חיילי'],
    parts: [
      say('slot_taken', 'המועד תפוס', 'המועד: יום רביעי 30.12 ב־11:00'),
      fixed('יש מקום ביום רביעי 30.12 ב־12:00, ב־13:00 או ב־14:00'),
    ],
    include: ['יום רביעי 30.12: 12:00, 13:00, 14:00'],
  },
  {
    id: 'toolong',
    title: 'השעה לא מתאימה',
    name: 'שני',
    gender: 'female',
    chat: [
      ['bot', 'רואי העריך 800-1200 ₪, סשן של 3 שעות. איזה יום נוח לך?'],
      ['customer', 'חמישי 31.12 ב16:00 אפשר?'],
    ],
    booking: [
      'סוג: קעקוע',
      'המקעקע: רואי חיילי',
      'הערכה: 800-1200 ₪, 180 דקות',
    ],
    parts: [
      say(
        'slot_invalid',
        'הסשן אורך 3 שעות ולא נגמר עד סוף יום העבודה ב־18:00',
      ),
      fixed('יש מקום ביום חמישי 31.12 ב־09:00, ב־10:00 או ב־15:00'),
    ],
    include: ['יום חמישי 31.12: 09:00, 10:00, 15:00'],
  },
  {
    id: 'full',
    title: 'היום מלא',
    name: null,
    gender: null,
    chat: [
      ['bot', 'איזה יום נוח לך?'],
      ['customer', 'אפשר שני הקרוב? זה היום היחיד שאני חופשי ממילואים'],
    ],
    booking: ['סוג: קעקוע', 'המקעקע: דור חיילי'],
    parts: [
      say(
        'day_full',
        'היום: יום שני 28.12',
        'אין מקום פנוי ביום הזה',
        'המועדים הקרובים הפנויים מופיעים מיד אחרי',
      ),
      fixed('יש מקום:\nביום שלישי 29.12 ב־09:00\nביום רביעי 30.12 ב־10:00'),
    ],
    include: ['יום שלישי 29.12: 09:00', 'יום רביעי 30.12: 10:00'],
  },
  {
    id: 'haggle',
    title: 'מתמקח על המחיר',
    name: 'אלון',
    gender: 'male',
    chat: [
      ['bot', 'רואי העריך 800-1200 ₪, סשן של 3 שעות. איזה יום נוח לך?'],
      ['customer', 'אחי זה יקר. אפשר לסגור על 600?'],
    ],
    booking: ['סוג: קעקוע', 'המקעקע: רואי חיילי', 'הערכה: 800-1200 ₪'],
    parts: [
      say(
        'haggle',
        'מה הלקוח כתב: אפשר לסגור על 600?',
        'הערכת מחיר: 800-1200 ₪',
      ),
    ],
  },
  {
    id: 'pain',
    title: 'שאלה כללית',
    name: 'ליאת',
    gender: 'female',
    chat: [
      ['bot', 'איפה על הגוף חשבת?'],
      ['customer', 'על הצלעות. זה כואב שם רצח נכון? 😅'],
    ],
    booking: [
      'סוג: קעקוע',
      'הקעקוע: משפט בכתב יד',
      'מיקום: צלעות',
      'חסר: גודל משוער',
    ],
    parts: [
      say('answer_question', 'השאלה: כמה כואב קעקוע על הצלעות', HOURS),
      say('resume_flow', 'חסר: גודל משוער'),
    ],
  },
  {
    id: 'complaint',
    title: 'לקוח לא מרוצה',
    name: 'ליאור',
    gender: 'male',
    chat: [
      [
        'customer',
        'היי, הקו של הקעקוע שעשיתי אצלכם יצא עקום. לא ככה דמיינתי את זה',
      ],
    ],
    first: true,
    parts: [say('handed_to_staff', 'הלקוח לא מרוצה ממשהו שקרה')],
  },
  {
    id: 'cantcome',
    title: 'לא יכולה להגיע',
    name: 'עדי',
    gender: 'female',
    chat: [['customer', 'היי הילדה שלי חולה, אני לא אוכל להגיע ברביעי']],
    first: true,
    parts: [
      say(
        'cancel_or_move',
        'התור: קעקוע ביום רביעי 30.12 ב־11:00 אצל רואי חיילי (סופי)',
      ),
    ],
  },
  {
    id: 'cancelled',
    title: 'התור בוטל',
    name: 'עידו',
    gender: 'male',
    chat: [
      ['bot', 'לבטל את התור של רביעי 30.12 ב־11:00?'],
      ['customer', 'כן, עובר דירה וזה לא הזמן. סליחה'],
    ],
    parts: [
      say(
        'appointment_cancelled',
        'התור: קעקוע ביום רביעי 30.12 ב־11:00 אצל רואי חיילי',
      ),
    ],
  },
  {
    id: 'waitlist',
    title: 'רשימת המתנה',
    name: 'נועה',
    gender: 'female',
    chat: [
      ['bot', '13:00 בשלישי תפוס. פנוי לי 15:00 או 16:00.'],
      ['customer', 'רק 13:00 מסתדר לי, תרשום אותי להמתנה?'],
    ],
    booking: ['סוג: פגישת ייעוץ', 'המקעקע: רואי חיילי'],
    parts: [
      say(
        'waitlist_joined',
        'המועד: יום שלישי 29.12 ב־13:00',
        'האמן: רואי חיילי',
        'מקום ברשימה: 2',
      ),
    ],
  },
  {
    id: 'proof',
    title: 'שילמה, ויש שאלה',
    name: 'מאיה',
    gender: 'female',
    chat: [
      ['bot', 'המקדמה היא 100 ₪. אחרי התשלום אפשר לשלוח כאן צילום של האישור.'],
      ['customer', '[תמונה] שילמתי! אגב צריך לאכול לפני?'],
    ],
    booking: [
      'סוג: קעקוע',
      'המועד: יום רביעי 30.12 ב־11:00, שמור עד שהמקדמה תאושר',
    ],
    parts: [
      say('proof_received'),
      say('answer_question', 'השאלה: האם צריך לאכול לפני הקעקוע', HOURS),
    ],
  },
  {
    id: 'waiting',
    title: 'מחכה לתשובה',
    name: 'רון',
    gender: 'male',
    chat: [
      ['bot', 'העברתי את חמישי 31.12 ב־12:00 לאישור, אעדכן אותך פה.'],
      ['customer', 'נו יש תשובה? 😬'],
    ],
    booking: [
      'סוג: פגישת ייעוץ',
      'המקעקע: רואי חיילי',
      'המועד: יום חמישי 31.12 ב־12:00, ממתין לאישור הסטודיו',
    ],
    parts: [say('still_checking')],
  },
  {
    id: 'healed',
    title: 'לקוחה חוזרת',
    name: 'דנה',
    gender: 'female',
    chat: [],
    first: true,
    parts: [
      say(
        'offer_next_session_healed',
        'הפרויקט: דרקון על הגב',
        'האמן: רואי חיילי',
      ),
    ],
  },
  {
    id: 'thanks',
    title: 'סיום',
    name: 'גיא',
    gender: 'male',
    chat: [
      [
        'bot',
        'התור נקבע: קעקוע עם רואי חיילי, יום רביעי 30.12 בשעה 11:00. נתראה!',
      ],
      ['customer', 'תותח אתה. כבר לא ישן מההתרגשות'],
    ],
    parts: [say('thanks')],
  },
];

const WHO = { customer: 'לקוח', bot: 'אתה', staff: 'צוות' } as const;
const lines = (c: Case): ChatLine[] =>
  c.chat.map(([from, text], i) => ({
    from,
    text,
    at: new Date(NOW.getTime() - (c.chat.length - i) * 60_000),
  }));

function newInput(c: Case): string {
  const goals = c.parts
    .flatMap((p) => (p.kind === 'say' ? [p] : []))
    .map((p) => {
      const goal = GOALS[p.what];
      if (!goal) throw new Error(`no new goal for ${p.what}`);
      const facts = p.facts
        .map((f) => f.replace(/^האמן:/u, 'המקעקע:'))
        .filter((f) => !f.startsWith('המועדים הקרובים'));
      return `<goal>\n${goal}${facts.length ? `\n<facts>\n${facts.map(escapeText).join('\n')}\n</facts>` : ''}\n</goal>`;
    });
  const appended = c.include
    ? []
    : c.parts.flatMap((p) => (p.kind === 'fixed' ? [p.text] : []));
  const who =
    c.gender === 'female'
      ? 'אישה'
      : c.gender === 'male'
        ? 'גבר'
        : 'לא ידוע אם אישה או גבר';
  return [
    c.chat.length
      ? `<conversation>\n${lines(c)
          .map((l) => `${sentAt(l.at)}${WHO[l.from]}: ${escapeText(l.text)}`)
          .join('\n')}\n</conversation>`
      : '',
    c.booking
      ? `<booking>\n${c.booking.map(escapeText).join('\n')}\n</booking>`
      : '',
    `<customer>\nשם: ${c.name ? escapeText(c.name) : 'לא ידוע'}\n${who}\n${c.first ? 'זו ההודעה הראשונה שלך בשיחה.' : 'השיחה כבר באמצע, בלי שלום.'}\n</customer>`,
    `<goals>\n${goals.join('\n')}\n</goals>`,
    c.include
      ? `<include>\n${c.include.map(escapeText).join('\n')}\n</include>`
      : '',
    appended.length
      ? `<appended>\n${appended.map(escapeText).join('\n\n')}\n</appended>`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const out = {
  base: studioBase(NOW, 'he'),
  prompts: { old: PHRASER_PROMPT, new: NEW_PROMPT },
  cases: CASES.map((c) => ({
    id: c.id,
    title: c.title,
    chat: c.chat,
    first: Boolean(c.first),
    facts: [
      ...c.parts.flatMap((p) => (p.kind === 'say' ? p.facts : [p.text])),
      ...(c.booking ?? []),
      ...(c.include ?? []),
      ...c.chat.filter(([f]) => f !== 'customer').map(([, t]) => t),
      ...(c.name ? [c.name] : []),
      '25.12.2026',
    ],
    said: c.chat.filter(([f]) => f === 'customer').map(([, t]) => t),
    include: c.include ?? [],
    append: c.parts.flatMap((p) => (p.kind === 'fixed' ? [p.text] : [])),
    input: {
      old: buildPhraserInput(c.parts, {
        customerName: c.name,
        gender: c.gender,
        firstReply: Boolean(c.first),
        history: lines(c),
        booking: c.booking ?? [],
      }),
      new: newInput(c),
    },
  })),
};
writeFileSync(here('cases.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(
  `${out.cases.length} cases; guide ${PHRASER_PROMPT.length} -> ${NEW_PROMPT.length} characters`,
);
