import { describe, expect, it } from 'vitest';
import type { BotTexts } from '../../../domain/settings/settings.rules.js';
import { DEPOSIT_MOVES, durationWords, estimateText, planReply, type ReplyInput, studioMessages } from './reply.rules.js';

const texts = {
  slotConfirmation: 'רק מוודא: {kind} עם {artist}, יום {weekday} {date} בשעה {time}. מאשר/ת?',
  depositNotice: 'אחרי שנאשר תתבקש מקדמה של {deposit}.',
} as BotTexts;
const request: NonNullable<ReplyInput['request']> = {
  kind: 'consultation',
  artistName: 'רואי',
  proposedStart: new Date(2026, 11, 22, 12, 0),
  deposit: null,
  missing: [],
  artistHours: 'ראשון–חמישי 10:00–19:00',
  estimate: null,
  staffRejectionReason: null,
};
const base: ReplyInput = { decision: { do: 'reply', reply: 'greeting' }, steps: [], slot: null, question: null, faqAnswer: null, customerQuestion: null, texts, request, appointment: null };
const step = (effects: string[]) => ({ entity: 'booking_requests' as const, id: 'r1', event: 'e', from: 'a', to: 'b', effects });

describe('planReply', () => {
  it('sends the slot confirmation as the studio wrote it, with the deposit notice when there is one', () => {
    const parts = planReply({ ...base, decision: { do: 'check_slot', id: 'r1', text: 'x', start: null }, steps: [step(['send_slot_confirmation'])], slot: { check: 'ok', problem: null, alternatives: [] } });
    expect(parts).toEqual([{ kind: 'fixed', text: 'רק מוודא: פגישת ייעוץ עם רואי, יום שלישי 22.12 בשעה 12:00. מאשר/ת?' }]);
    const withDeposit = planReply({ ...base, request: { ...request, deposit: 200 }, decision: { do: 'check_slot', id: 'r1', text: 'x', start: null }, steps: [step(['send_slot_confirmation'])] });
    expect(withDeposit[0]).toMatchObject({ text: expect.stringContaining('מקדמה של 200 ₪') });
  });

  it('a FAQ answer goes out as written (X6); without one the model phrases it', () => {
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, faqAnswer: 'כן, אפשר באשראי.' })).toEqual([{ kind: 'fixed', text: 'כן, אפשר באשראי.', first: true }]);
    // B-77: with nothing open, the answer ends with an offer to book.
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, faqAnswer: 'כן.', inviteBooking: true }).map((p) => (p.kind === 'say' ? p.what : p.text))).toEqual(['כן.', 'invite_booking']);
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, customerQuestion: 'יש חניה?' })).toEqual([
      { kind: 'say', what: 'answer_question', facts: ['השאלה: יש חניה?'] },
    ]);
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, customerQuestion: 'מה השעות?', studioHours: 'ראשון 10:00-18:00' })).toEqual([
      { kind: 'say', what: 'answer_question', facts: ['השאלה: מה השעות?', 'שעות הסטודיו: ראשון 10:00-18:00'] },
    ]);
  });

  it('BC-087: after an answer mid-booking, the reply goes back to the booking', () => {
    const parts = planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, customerQuestion: 'יש חניה?', resumeFlow: ['השאלה הפתוחה: אצל איזה מקעקע'] });
    expect(parts.map((p) => (p.kind === 'say' ? p.what : p.text))).toEqual(['answer_question', 'resume_flow']);
    expect(parts[1]).toEqual({ kind: 'say', what: 'resume_flow', facts: ['השאלה הפתוחה: אצל איזה מקעקע'] });
  });

  it('with the health form missing, the question is answered first and the form asked for after it', () => {
    const withFaq = planReply({ ...base, decision: { do: 'reply', reply: 'sign_form_first', appointmentId: 'a1' }, faqAnswer: 'יש חניה כחולה-לבנה ברחוב.' });
    expect(withFaq.map((p) => (p.kind === 'say' ? p.what : p.text))).toEqual(['יש חניה כחולה-לבנה ברחוב.', 'sign_form_first']);
    const free = planReply({ ...base, decision: { do: 'reply', reply: 'sign_form_first', appointmentId: 'a1' }, customerQuestion: 'אפשר לבוא עם חבר?' });
    expect(free.map((p) => (p.kind === 'say' ? p.what : p.text))).toEqual(['answer_question', 'sign_form_first']);
  });

  it('a taken slot is said by the model, with the alternatives it must hold (BC-170)', () => {
    const parts = planReply({
      ...base,
      decision: { do: 'check_slot', id: 'r1', text: 'x', start: null },
      steps: [step(['offer_alternatives'])],
      slot: { check: 'taken', problem: 'taken', alternatives: [] },
      question: { kind: 'choose_slot', target: { entity: 'booking_request', id: 'r1' }, options: [{ label: 'יום שני 22.12 ב־12:00', value: 'x' }], askedAt: 'x' },
    });
    expect(parts).toEqual([
      { kind: 'say', what: 'slot_taken', facts: ['המועד תפוס'] },
      { kind: 'include', text: 'יש מקום ביום שני 22.12 ב־12:00', include: { lines: ['יום שני 22.12: 12:00'], days: [{ weekday: 'שני', date: '22.12', times: ['12:00'], required: ['12:00'] }], must: [] } },
    ]);
  });

  it('BC-170: thanks and "one moment" do not list the open choices again', () => {
    const question = { kind: 'choose_slot' as const, target: null, options: [{ label: 'יום שני 22.12 ב־12:00', value: 'x' }], askedAt: 'x' };
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'hold_on' }, question })).toEqual([{ kind: 'say', what: 'hold_on', facts: [] }]);
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, faqAnswer: 'כן.', question })).toContainEqual({ kind: 'fixed', text: 'יש מקום ביום שני 22.12 ב־12:00' });
  });

  it('BC-183: "it is expensive" is explained, then only whether to set an appointment, with no times', () => {
    const question = { kind: 'want_slot' as const, target: null, options: [], askedAt: 'x' };
    const said = (extra: Partial<ReplyInput>) => planReply({ ...base, decision: { do: 'reply', reply: 'haggle' }, ...extra }).map((p) => (p.kind === 'say' ? p.what : p.kind));
    expect(said({ decision: { do: 'reply', reply: 'haggle', thenBook: {} }, question })).toEqual(['haggle', 'ask_to_book']);
    expect(said({ inviteBooking: true })).toEqual(['haggle', 'ask_to_book']);
    expect(said({})).toEqual(['haggle']);
  });

  it('BC-183: "no such artist" is the studio\'s own words with the list in them, once', () => {
    const question = { kind: 'choose_artist' as const, target: null, options: [{ label: 'רואי: https://x.co/roee', value: 's1' }, { label: 'מאיה', value: 's2' }, { label: 'לא משנה לי', value: 'any' }], askedAt: 'x' };
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'unknown_artist' }, askedArtist: 'דניאל', question })).toEqual([
      { kind: 'fixed', text: 'אין לנו דניאל בסטודיו, הנה המקעקעים שכרגע עובדים אצלנו:\nרואי: https://x.co/roee\nמאיה' },
    ]);
  });

  it('asks for the slot with the artist hours as the only facts', () => {
    expect(planReply({ ...base, decision: { do: 'start_request', data: { kind: 'consultation' }, slotText: null }, steps: [step(['ask_slot'])] })).toEqual([
      { kind: 'say', what: 'ask_slot', facts: ['הימים והשעות של רואי: ראשון–חמישי 10:00–19:00'] },
    ]);
  });

  it('never stays silent: a slot not understood, a day with nothing free, a turn with nothing to say', () => {
    const check = { do: 'check_slot' as const, id: 'r1', text: '20.12 ב14', start: null };
    expect(planReply({ ...base, decision: check, slotNote: { kind: 'unclear' } })).toEqual([{ kind: 'say', what: 'slot_unclear', facts: [] }]);
    expect(planReply({ ...base, decision: check, slotNote: { kind: 'day_full', day: 'רביעי 23.12' } })).toEqual([{ kind: 'say', what: 'day_full', facts: ['היום: רביעי 23.12'] }]);
    expect(planReply({ ...base, decision: check })).toEqual([{ kind: 'say', what: 'ask_again', facts: [] }]);
    expect(planReply({ ...base, decision: { do: 'external' } })).toEqual([]);
  });

  it('a free answer may use the answer facts (next appointment, how prices are given)', () => {
    expect(planReply({ ...base, decision: { do: 'reply', reply: 'answer' }, customerQuestion: 'מתי התור שלי?', answerFacts: ['התור הקרוב של הלקוח: יום שני 21.12 ב־12:00'] })).toEqual([
      { kind: 'say', what: 'answer_question', facts: ['השאלה: מתי התור שלי?', 'התור הקרוב של הלקוח: יום שני 21.12 ב־12:00'] },
    ]);
  });

  it('BC-088: a handoff says the studio\'s fixed line; a complaint is answered in a person\'s words', () => {
    const withAck = { ...base, texts: { ...texts, staffHoldAck: 'קיבלתי 🖤 ההודעה שלך כבר אצל הצוות.' } };
    expect(planReply({ ...withAck, decision: { do: 'handoff', reason: 'medical' } })).toEqual([{ kind: 'fixed', text: 'קיבלתי 🖤 ההודעה שלך כבר אצל הצוות.' }]);
    expect(planReply({ ...withAck, decision: { do: 'handoff', reason: 'complaint' } })).toEqual([{ kind: 'say', what: 'handed_to_staff', facts: ['הלקוח לא מרוצה ממשהו שקרה'] }]);
  });

  it('R12: one artist is introduced with his work; a changed time is confirmed in a few words', () => {
    const one = { kind: 'choose_artist' as const, target: { entity: 'booking_request' as const, id: 'r1' }, options: [{ label: 'רואי: https://x.co/roee', value: 's1' }], askedAt: 'x' };
    expect(planReply({ ...base, decision: { do: 'ask', kind: 'choose_artist', targetId: 'r1' }, question: one })).toEqual([
      { kind: 'say', what: 'introduce_artist', facts: ['המקעקע: רואי'] },
      { kind: 'include', text: 'העבודות של רואי: https://x.co/roee', include: { lines: ['רואי: https://x.co/roee'], days: [], must: ['https://x.co/roee'] } },
    ]);
    const moved = planReply({
      ...base,
      decision: { do: 'request_event', id: 'r1', event: 'slot_change_requested', data: {} },
      steps: [step(['send_slot_confirmation'])],
      request: { ...request, proposedStart: new Date(2026, 11, 23, 16, 0) },
    });
    expect(moved).toEqual([{ kind: 'say', what: 'confirm_new_slot', facts: ['המועד: יום רביעי 23.12 ב־16:00'] }]);
  });
});

describe('after "the appointment is set" (BC-177)', () => {
  const confirmed = (kind: 'session' | 'consultation', over: Partial<BotTexts> = {}) =>
    planReply({
      ...base,
      decision: { do: 'external' },
      steps: [step(['send_booking_confirmed'])],
      texts: { ...texts, bookingConfirmed: 'התור נקבע', arrivalInfo: 'הגעה', tattooPreparation: 'הכנה', ...over },
      appointment: { kind, artistName: 'רואי', start: new Date(2026, 11, 22, 12, 0), formLink: null, deposit: null, paymentInstructions: null, hoursLeft: null },
    });
  it('a tattoo gets how to arrive and how to prepare as a message of its own, a consultation only the first', () => {
    expect(studioMessages(confirmed('session'))).toEqual(['התור נקבע', 'הגעה\n\nהכנה']);
    expect(studioMessages(confirmed('consultation'))).toEqual(['התור נקבע', 'הגעה']);
  });
  it('an emptied text is not sent', () => {
    expect(studioMessages(confirmed('session', { arrivalInfo: ' ', tattooPreparation: '' }))).toEqual(['התור נקבע']);
  });
});

describe('estimateText (B-72)', () => {
  const e = { priceMin: 800, priceMax: 1200, durationMinutes: 180, sessions: 1, deposit: 0 };
  it('says the range, that it is not final, and the session length, the same way every time', () => {
    expect(estimateText(e, 'רואי')).toBe('רואי העריך: 800-1200 ₪ (טווח, לא מחיר סופי), וסשן של כ־3 שעות.');
  });
  it('with several sessions the range is for the whole piece and only the first is booked now', () => {
    expect(estimateText({ ...e, sessions: 3, durationMinutes: 150 }, null)).toBe(
      'ההערכה: 800-1200 ₪ לכל העבודה (טווח, לא מחיר סופי), בערך 3 סשנים של כ־שעתיים וחצי כל אחד. עכשיו נקבע את הסשן הראשון.',
    );
  });
  it('BC-174: says the deposit of the job and that it comes off the price', () => {
    expect(estimateText({ ...e, deposit: 200 }, 'רואי')).toBe('רואי העריך: 800-1200 ₪ (טווח, לא מחיר סופי), וסשן של כ־3 שעות. המקדמה היא 200 ₪, והיא יורדת מהמחיר הסופי.');
  });
  it('reads lengths as words', () => {
    expect([60, 90, 120, 45, 200].map(durationWords)).toEqual(['שעה', 'שעה וחצי', 'שעתיים', '45 דקות', '3 שעות ו־20 דקות']);
  });

  it('B4: slots offered on a day the customer named before say so', () => {
    const question = { kind: 'choose_slot' as const, target: { entity: 'booking_request' as const, id: 'r1' }, options: [{ label: 'שלישי 22.12 ב־12:00', value: '2026-12-22T10:00:00.000Z' }], askedAt: '' };
    const parts = planReply({ ...base, decision: { do: 'external' }, steps: [step(['send_estimate', 'ask_slot'])], question, askedBefore: 'הלקוח ביקש קודם: "שלישי הקרוב"' });
    expect(parts).toContainEqual({ kind: 'say', what: 'offer_day_slots', facts: ['הלקוח ביקש קודם: "שלישי הקרוב"'] });
  });
});

describe('planReply: a move of an appointment (BC-106)', () => {
  const start = new Date(2026, 11, 20, 12, 0);
  const confirm = (depositSent: boolean, stands: boolean) =>
    planReply({ ...base, request: { ...request, deposit: depositSent ? null : 200, moves: { start, stands, depositSent } }, decision: { do: 'check_slot', id: 'r1', text: 'x', start: null }, steps: [step(['send_slot_confirmation'])] })[0] as { text: string };

  it('says what stays meanwhile, and a deposit already sent moves instead of being asked for', () => {
    expect(confirm(true, true).text).toContain('עד שהמועד החדש נסגר, התור שלך ביום ראשון 20.12');
    expect(confirm(true, true).text).toContain(DEPOSIT_MOVES);
    expect(confirm(true, true).text).not.toContain('תתבקש מקדמה');
    expect(confirm(false, false).text).toContain('תתבקש מקדמה של 200 ₪');
    expect(confirm(false, false).text).not.toContain('נשאר');
  });

  it('BC-107: a closed request names the appointments that stand', () => {
    const parts = planReply({ ...base, decision: { do: 'request_event', id: 'r1', event: 'cancelled', data: {} }, standing: ['תור בשביל שירן'] });
    expect(parts).toContainEqual({ kind: 'say', what: 'request_cancelled', facts: ['נשאר כמו שהוא, לא בוטל: תור בשביל שירן'] });
  });
});
