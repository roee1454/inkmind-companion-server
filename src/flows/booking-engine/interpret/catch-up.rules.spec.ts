import { describe, expect, it } from 'vitest';
import { type Interpretation, NOT_UNDERSTOOD } from './interpretation.rules.js';
import {
  agreedTo,
  buildCatchUpInput,
  type CatchUpOutput,
  caughtSummary,
  checkCatchUp,
  NOTHING_CAUGHT,
  pickUpReading,
  withCatchUp,
} from './catch-up.rules.js';
import { afterStaff, interpreterContext } from './context.rules.js';

// Saturday night, the studio's clock (the tests run in Asia/Jerusalem).
const now = new Date(2026, 11, 20, 0, 50);

// The conversation of 2026-12-19 that started BC-084, as the lines since the bot's last turn.
const handback = [
  { from: 'staff' as const, text: 'היי רואי זמין בשלישי הקרוב באיזה רק אח?' },
  { from: 'customer' as const, text: 'מצוין אני רוצה קעקוע של גוקו ברגל שלי' },
  { from: 'customer' as const, text: 'שעה שתיים כזה' },
  { from: 'customer' as const, text: '[תמונה]' },
  { from: 'customer' as const, text: 'דברים בסגנון הזה אני רוצה' },
];
const editedDraft = [
  {
    from: 'staff' as const,
    text: 'רואי חיילי העריך: 1400-1700 ₪ (טווח, לא מחיר סופי), וסשן של כ־4 שעות.\n\nיאללה אז שלישי ב14:00?',
  },
  { from: 'customer' as const, text: 'נשמע מעולה' },
];
const out = (o: Partial<CatchUpOutput>): CatchUpOutput => ({
  ...NOTHING_CAUGHT,
  ...o,
});

describe('checkCatchUp', () => {
  it('keeps details quoted from the customer and the day joined from the staff line', () => {
    const c = checkCatchUp(
      out({
        description: { value: 'גוקו', quote: 'קעקוע של גוקו' },
        placement: { value: 'רגל', quote: 'ברגל שלי' },
        slot: {
          text: '2026-12-22 14:00',
          quotes: ['רואי זמין בשלישי הקרוב', 'שעה שתיים כזה'],
          agreedQuote: null,
        },
      }),
      handback,
    );
    expect(c).toEqual({
      kind: null,
      artist: null,
      description: 'גוקו',
      placement: 'רגל',
      size: null,
      slotText: '2026-12-22 14:00',
      agreed: false,
    });
    expect(caughtSummary(c)).toBe(
      'הקעקוע: גוקו · מיקום: רגל · מועד: 22.12 ב־14:00',
    );
  });

  it('drops a fact whose words are not in the conversation, and a detail only staff said', () => {
    const c = checkCatchUp(
      out({
        description: { value: 'דרקון', quote: 'קעקוע של דרקון' },
        size: { value: 'קטן', quote: 'רואי זמין' },
        slot: {
          text: '2026-12-23 10:00',
          quotes: ['ברביעי בעשר'],
          agreedQuote: null,
        },
      }),
      handback,
    );
    expect(c).toEqual({
      kind: null,
      artist: null,
      description: null,
      placement: null,
      size: null,
      slotText: null,
      agreed: false,
    });
  });

  it('drops a time that is not in the form of slotText', () => {
    const c = checkCatchUp(out({ slot: { text: 'שלישי בשתיים', quotes: ['יאללה אז שלישי ב14:00'], agreedQuote: null } }), editedDraft);
    expect(c.slotText).toBeNull();
  });

  it('a yes to the exact time staff offered is agreed; a yes before the offer, or to a day with no hour, is not', () => {
    const agreed = checkCatchUp(
      out({
        slot: {
          text: '2026-12-22 14:00',
          quotes: ['יאללה אז שלישי ב14:00'],
          agreedQuote: 'נשמע מעולה',
        },
      }),
      editedDraft,
    );
    expect(agreed).toMatchObject({ slotText: '2026-12-22 14:00', agreed: true });
    const before = [editedDraft[1]!, editedDraft[0]!];
    expect(
      checkCatchUp(
        out({
          slot: {
            text: '2026-12-22 14:00',
            quotes: ['יאללה אז שלישי ב14:00'],
            agreedQuote: 'נשמע מעולה',
          },
        }),
        before,
      ).agreed,
    ).toBe(false);
    const dayOnly = [
      { from: 'staff' as const, text: 'אז בשלישי?' },
      { from: 'customer' as const, text: 'סגור' },
    ];
    expect(
      checkCatchUp(
        out({
          slot: { text: '2026-12-22', quotes: ['אז בשלישי'], agreedQuote: 'סגור' },
        }),
        dayOnly,
      ),
    ).toMatchObject({ slotText: '2026-12-22', agreed: false });
  });

  it('a yes quoted from staff is no customer agreement', () => {
    expect(
      checkCatchUp(
        out({
          slot: {
            text: '2026-12-22 14:00',
            quotes: ['יאללה אז שלישי ב14:00'],
            agreedQuote: 'יאללה',
          },
        }),
        editedDraft,
      ).agreed,
    ).toBe(false);
  });
});

// The conversation of 2026-12-25 that started BC-180: staff wrote last, then gave it back.
const toConsult = [
  { from: 'bot' as const, text: 'רוצה שנקבע ייעוץ לפני?' },
  { from: 'staff' as const, text: 'תכתוב לי פה קצת יותר על הקעקוע נקבע לך פגישת יעוץ', staffName: 'רואי חיילי' },
  { from: 'customer' as const, text: 'אני רוצה קעקוע בנוני של כדור כדורגל על היד קדמית' },
  { from: 'staff' as const, text: 'הבנתי אין בעיה אז אני אקבע לך אצלי ייעוץ פשוט', staffName: 'רואי חיילי' },
];

describe('what staff settled is booked (BC-180)', () => {
  const quote = 'אני אקבע לך אצלי ייעוץ';

  it('keeps the kind staff named, and the one who wrote "אצלי" as the artist', () => {
    const c = checkCatchUp(out({ kind: { value: 'consultation', quote }, artist: { value: 'רואי חיילי', quote } }), toConsult);
    expect(c).toMatchObject({ kind: 'consultation', artist: 'רואי חיילי' });
    expect(caughtSummary(c)).toBe('לקבוע: פגישת ייעוץ · אצל: רואי חיילי');
    expect(pickUpReading(c)).toMatchObject({ intent: 'book', confidence: 'high', kind: 'consultation', artist: 'רואי חיילי' });
  });

  it("never takes the bot's own offer, nor an artist the line does not say", () => {
    const c = checkCatchUp(out({ kind: { value: 'consultation', quote: 'רוצה שנקבע ייעוץ לפני' }, artist: { value: 'מאיה', quote } }), toConsult);
    expect(c).toMatchObject({ kind: null, artist: null });
  });

  it('shows the reader who of the staff wrote each line', () => {
    expect(buildCatchUpInput(toConsult, [], 'now', [])).toContain('4. צוות (רואי חיילי): הבנתי');
  });

  it('a "סבבה" to it starts the booking only when nothing is open', () => {
    const c = checkCatchUp(out({ kind: { value: 'consultation', quote } }), toConsult);
    const yes: Interpretation = { ...NOT_UNDERSTOOD, confidence: 'high', intent: 'confirm' };
    expect(withCatchUp(yes, c, true)).toMatchObject({ intent: 'book', kind: 'consultation' });
    expect(withCatchUp(yes, c)).toMatchObject({ intent: 'confirm', kind: null });
  });
});

describe('withCatchUp', () => {
  const reading = (r: Partial<Interpretation>): Interpretation => ({
    ...NOT_UNDERSTOOD,
    confidence: 'high',
    ...r,
  });
  const caught = {
    kind: null,
    artist: null,
    description: 'גוקו',
    placement: 'רגל',
    size: null,
    slotText: '2026-12-22 14:00',
    agreed: false,
  };

  it('fills what the message left out and completes an hour with the day staff named', () => {
    const merged = withCatchUp(
      reading({
        intent: 'give_details',
        description: 'בסגנון התמונות',
        slotText: '14:00',
      }),
      caught,
    );
    expect(merged).toMatchObject({
      description: 'בסגנון התמונות',
      placement: 'רגל',
      slotText: '2026-12-22 14:00',
    });
  });

  it("keeps the customer's own exact time over the catch-up's", () => {
    expect(
      withCatchUp(
        reading({ intent: 'propose_slot', slotText: '2026-12-23 10:00' }),
        caught,
      ).slotText,
    ).toBe('2026-12-23 10:00');
  });

  it('agreement holds only for the same start, however it is written', () => {
    const c = { ...caught, slotText: '2026-12-22 14:00', agreed: true };
    expect(agreedTo(c, '2026-12-22 14:00')).toBe(true);
    expect(agreedTo(c, '2026-12-22 15:00')).toBe(false);
    expect(agreedTo({ ...c, agreed: false }, '2026-12-22 14:00')).toBe(false);
  });
});

describe('interpreterContext after staff (BC-084)', () => {
  it('says the customer answers the staff line when staff wrote last', () => {
    const base = {
      now,
      language: 'he' as const,
      studioContext: '',
      question: null,
      focus: null,
      request: null,
      appointments: [],
      status: { deposit: null, formPending: false, waitlist: null },
      artists: [],
      faqs: [],
      attachments: 0,
    };
    expect(
      interpreterContext({
        ...base,
        history: [{ from: 'staff', text: 'שלישי ב־14:00?' }],
      }).waitingFor,
    ).toBe(afterStaff('nothing open'));
    expect(
      interpreterContext({
        ...base,
        history: [{ from: 'bot', text: 'איזה יום נוח לך?' }],
      }).waitingFor,
    ).toBe('nothing open');
  });
});
