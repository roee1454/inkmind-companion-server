import { describe, expect, it } from 'vitest';
import { type Interpretation, NOT_UNDERSTOOD } from './interpretation.rules.js';
import {
  agreedTo,
  type CatchUpOutput,
  caughtSummary,
  checkCatchUp,
  NOTHING_CAUGHT,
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
          text: 'שלישי הקרוב בשעה שתיים',
          quotes: ['רואי זמין בשלישי הקרוב', 'שעה שתיים כזה'],
          agreedQuote: null,
        },
      }),
      handback,
      now,
    );
    expect(c).toEqual({
      description: 'גוקו',
      placement: 'רגל',
      size: null,
      slotText: 'שלישי הקרוב בשעה שתיים',
      agreed: false,
    });
    expect(caughtSummary(c)).toBe(
      'הקעקוע: גוקו · מיקום: רגל · מועד: שלישי הקרוב בשעה שתיים',
    );
  });

  it('drops a fact whose words are not in the conversation, and a detail only staff said', () => {
    const c = checkCatchUp(
      out({
        description: { value: 'דרקון', quote: 'קעקוע של דרקון' },
        size: { value: 'קטן', quote: 'רואי זמין' },
        slot: {
          text: 'רביעי ב־10',
          quotes: ['ברביעי בעשר'],
          agreedQuote: null,
        },
      }),
      handback,
      now,
    );
    expect(c).toEqual({
      description: null,
      placement: null,
      size: null,
      slotText: null,
      agreed: false,
    });
  });

  it('drops a time whose words contradict the lines they are quoted from', () => {
    const c = checkCatchUp(
      out({
        slot: {
          text: 'שלישי ב־16:00',
          quotes: ['יאללה אז שלישי ב14:00'],
          agreedQuote: null,
        },
      }),
      editedDraft,
      now,
    );
    expect(c.slotText).toBeNull();
  });

  it('a yes to the exact time staff offered is agreed; a yes before the offer, or to a day with no hour, is not', () => {
    const agreed = checkCatchUp(
      out({
        slot: {
          text: 'שלישי ב־14:00',
          quotes: ['יאללה אז שלישי ב14:00'],
          agreedQuote: 'נשמע מעולה',
        },
      }),
      editedDraft,
      now,
    );
    expect(agreed).toMatchObject({ slotText: 'שלישי ב־14:00', agreed: true });
    const before = [editedDraft[1]!, editedDraft[0]!];
    expect(
      checkCatchUp(
        out({
          slot: {
            text: 'שלישי ב־14:00',
            quotes: ['יאללה אז שלישי ב14:00'],
            agreedQuote: 'נשמע מעולה',
          },
        }),
        before,
        now,
      ).agreed,
    ).toBe(false);
    const dayOnly = [
      { from: 'staff' as const, text: 'אז בשלישי?' },
      { from: 'customer' as const, text: 'סגור' },
    ];
    expect(
      checkCatchUp(
        out({
          slot: { text: 'שלישי', quotes: ['אז בשלישי'], agreedQuote: 'סגור' },
        }),
        dayOnly,
        now,
      ),
    ).toMatchObject({ slotText: 'שלישי', agreed: false });
  });

  it('a yes quoted from staff is no customer agreement', () => {
    expect(
      checkCatchUp(
        out({
          slot: {
            text: 'שלישי ב־14:00',
            quotes: ['יאללה אז שלישי ב14:00'],
            agreedQuote: 'יאללה',
          },
        }),
        editedDraft,
        now,
      ).agreed,
    ).toBe(false);
  });
});

describe('withCatchUp', () => {
  const reading = (r: Partial<Interpretation>): Interpretation => ({
    ...NOT_UNDERSTOOD,
    confidence: 'high',
    ...r,
  });
  const caught = {
    description: 'גוקו',
    placement: 'רגל',
    size: null,
    slotText: 'שלישי הקרוב בשעה שתיים',
    agreed: false,
  };

  it('fills what the message left out and completes an hour with the day staff named', () => {
    const merged = withCatchUp(
      reading({
        intent: 'give_details',
        description: 'בסגנון התמונות',
        slotText: 'שעה שתיים',
      }),
      caught,
      now,
    );
    expect(merged).toMatchObject({
      description: 'בסגנון התמונות',
      placement: 'רגל',
      slotText: 'שלישי הקרוב בשעה שתיים',
    });
  });

  it("keeps the customer's own exact time over the catch-up's", () => {
    expect(
      withCatchUp(
        reading({ intent: 'propose_slot', slotText: 'רביעי ב־10:00' }),
        caught,
        now,
      ).slotText,
    ).toBe('רביעי ב־10:00');
  });

  it('agreement holds only for the same start, however it is written', () => {
    const c = { ...caught, slotText: 'שלישי ב־14:00', agreed: true };
    expect(agreedTo(c, 'שלישי ב14:00', now)).toBe(true);
    expect(agreedTo(c, 'יום שלישי 22.12 ב־14:00', now)).toBe(true);
    expect(agreedTo(c, 'שלישי ב־15:00', now)).toBe(false);
    expect(agreedTo({ ...c, agreed: false }, 'שלישי ב־14:00', now)).toBe(false);
  });
});

describe('interpreterContext after staff (BC-084)', () => {
  it('says the customer answers the staff line when staff wrote last', () => {
    const base = {
      now,
      language: 'he' as const,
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
