import { describe, expect, it } from 'vitest';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { quickAnswer } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { type Interpretation, NOT_UNDERSTOOD } from '../interpret/interpretation.rules.js';
import type { Focus, TurnInput } from './decision/decision.rules.js';
import { decideTurn, pickFocus } from './turn.rules.js';
import { unclearStreak } from './handoff.rules.js';
import { artistInText, languageOf, toldLanguage } from './words.rules.js';

const read = (r: Partial<Interpretation>): Interpretation => ({ ...NOT_UNDERSTOOD, confidence: 'high', ...r });
const askedAt = '2026-12-14T10:00:00.000Z';
const artists = [
  { id: 's1', name: 'רואי' },
  { id: 's2', name: 'מאיה' },
];

const noFiles = { media: 0, textless: false, deposit: null };

function turn(focus: Focus, reading: Interpretation, extra: Partial<TurnInput> = {}) {
  return decideTurn({ focus, appointments: [], question: null, quick: null, reading, unclearStreak: 0, artists, ...noFiles, ...extra });
}
function answer(question: BotQuestion, text: string, extra: Partial<TurnInput> = {}) {
  return decideTurn({
    ...noFiles,
    focus: null,
    appointments: [],
    question,
    quick: quickAnswer(question, text),
    reading: NOT_UNDERSTOOD,
    unclearStreak: 0,
    artists,
    ...extra,
  });
}
const req = (state: Extract<Focus, { entity: 'booking_request' }>['state']): Focus => ({ entity: 'booking_request', id: 'r1', state });

describe('pickFocus', () => {
  const start = new Date('2026-12-20T08:00:00Z');
  it('prefers the open request, then a held appointment, then the next confirmed one', () => {
    const appts = [
      { id: 'a1', state: 'confirmed' as const, start },
      { id: 'a2', state: 'held' as const, start },
    ];
    expect(pickFocus({ openRequest: { id: 'r1', state: 'choosing_slot' }, appointments: appts })).toMatchObject({ entity: 'booking_request' });
    expect(pickFocus({ openRequest: null, appointments: appts })).toMatchObject({ id: 'a2' });
    expect(pickFocus({ openRequest: null, appointments: [appts[0]!] })).toMatchObject({ id: 'a1' });
    expect(pickFocus({ openRequest: null, appointments: [] })).toBeNull();
  });
});

describe('the price of a tattoo (BC-180)', () => {
  const price = (r: Partial<Interpretation> = {}) => read({ intent: 'ask_price', question: 'כמה יעלה', ...r });

  it('opens a tattoo request, so the bot asks for the idea, with what was already said', () => {
    expect(turn(null, price())).toEqual({ do: 'start_request', data: { kind: 'session' }, slotText: null });
    expect(turn(null, price({ placement: 'יד קדמית', size: 'בינוני' }))).toMatchObject({ do: 'start_request', data: { kind: 'session', details: { placement: 'יד קדמית', size: 'בינוני' } } });
    expect(turn(req('choosing_kind'), price())).toMatchObject({ do: 'request_event', event: 'kind_chosen', data: { kind: 'session' } });
  });
  it('asks for the missing details while they are collected, and takes the ones that came', () => {
    expect(turn(req('collecting_details'), price())).toEqual({ do: 'reply', reply: 'price_first' });
    expect(turn(req('collecting_details'), price({ description: 'ורד' }))).toMatchObject({ do: 'request_event', event: 'details_given', data: { details: { description: 'ורד' } } });
    expect(turn(req('awaiting_estimate'), price())).toEqual({ do: 'reply', reply: 'waiting_for_artist' });
  });
  it('is answered as a question past the details, for a consultation, and with something booked', () => {
    expect(turn(req('choosing_slot'), price())).toEqual({ do: 'reply', reply: 'answer' });
    expect(turn(null, price({ kind: 'consultation' }))).toEqual({ do: 'reply', reply: 'answer' });
    expect(turn(null, price(), { openProject: { id: 'p1' } })).toEqual({ do: 'reply', reply: 'answer' });
    expect(turn({ entity: 'appointment', id: 'a1', state: 'confirmed' }, price())).toEqual({ do: 'reply', reply: 'answer' });
  });
});

describe('decideTurn: nothing open', () => {
  it('starts a request on a booking intent and keeps what was already said', () => {
    expect(turn(null, read({ intent: 'book', kind: 'session', size: 10, slotText: 'שבוע הבא' }))).toEqual({
      do: 'start_request',
      data: { kind: 'session', details: { size: 10 }, slotText: 'שבוע הבא' },
      slotText: 'שבוע הבא',
    });
  });
  it('takes an artist named in the first message, so he is not asked for again', () => {
    expect(turn(null, read({ intent: 'book', kind: 'consultation', artist: 'מאיה' }))).toMatchObject({ do: 'start_request', data: { kind: 'consultation', artistId: 's2' } });
    expect(turn(req('choosing_kind'), read({ intent: 'choose_kind', kind: 'consultation', artist: 'רואי' }))).toMatchObject({
      do: 'request_event',
      event: 'kind_chosen',
      data: { kind: 'consultation', artistId: 's1' },
    });
  });
  it('keeps a day said with the artist answer for when the request asks for a slot', () => {
    expect(turn(req('choosing_artist'), read({ intent: 'choose_option', artist: 'מאיה', slotText: 'יום שלישי ב־12' }))).toMatchObject({
      event: 'artist_chosen',
      data: { artistId: 's2', slotText: 'יום שלישי ב־12' },
    });
  });
  it('answers a question without opening a request', () => {
    expect(turn(null, read({ intent: 'faq', question: 'כמה עולה' }))).toEqual({ do: 'reply', reply: 'answer' });
    expect(turn(null, read({ intent: 'greeting' }))).toEqual({ do: 'reply', reply: 'greeting' });
  });
});

describe('decideTurn: safety from the live test (BC-051)', () => {
  it('hands a complaint, a minor and an offensive design to staff, and another language with its own reason', () => {
    expect(turn(null, read({ intent: 'complaint' }))).toEqual({ do: 'handoff', reason: 'complaint' });
    expect(turn(req('choosing_artist'), read({ intent: 'minor' }))).toEqual({ do: 'handoff', reason: 'minor' });
    expect(turn(req('collecting_details'), read({ intent: 'offensive' }))).toEqual({ do: 'handoff', reason: 'offensive' });
    expect(turn(null, read({ intent: 'book' }), { foreign: true })).toEqual({ do: 'handoff', reason: 'language' });
  });
  it('is honest about being a bot, and does not push a booking on a cancel with nothing booked', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'about_bot' }))).toEqual({ do: 'reply', reply: 'about_bot' });
    expect(turn(null, read({ intent: 'cancel' }))).toEqual({ do: 'reply', reply: 'no_appointment' });
    expect(turn(null, read({ intent: 'cant_come' }))).toEqual({ do: 'reply', reply: 'no_appointment' });
  });
  it('"I paid" with nothing waiting for it is noted for staff; a picture with nothing open asks what to book', () => {
    expect(turn(req('awaiting_staff'), read({ intent: 'paid' }))).toEqual({ do: 'reply', reply: 'payment_noted' });
    expect(turn(null, NOT_UNDERSTOOD, { media: 1, textless: true })).toEqual({ do: 'reply', reply: 'picture_first' });
  });
  it('G3: matches an artist spelled another way, only when one artist is that close', () => {
    const ours = [{ id: 's1', name: 'רואי חיילי' }, { id: 's2', name: 'נועם' }, { id: 's3', name: 'מאיה' }];
    expect(turn(req('choosing_artist'), read({ intent: 'choose_artist', artist: 'רועי' }), { artists: ours })).toMatchObject({ data: { artistId: 's1' } });
    expect(turn(req('choosing_artist'), read({ intent: 'choose_artist', artist: 'נעם' }), { artists: ours })).toMatchObject({ data: { artistId: 's2' } });
    expect(turn(req('choosing_artist'), read({ intent: 'choose_artist', artist: 'אבי' }), { artists: ours })).toEqual({ do: 'reply', reply: 'unknown_artist' });
  });
  it('finds the artist named in the text when the reading gave none', () => {
    const ours = [{ id: 's1', name: 'רואי חיילי' }, { id: 's2', name: 'מאיה' }];
    expect(artistInText(ours, 'אמרתי רועי אחי')).toBe('s1');
    expect(artistInText(ours, 'סבבה תודה')).toBeNull();
    expect(turn(req('choosing_artist'), NOT_UNDERSTOOD, { artists: ours, textArtist: 's1' })).toMatchObject({ event: 'artist_chosen', data: { artistId: 's1' } });
  });
  it('tells Hebrew, English and a language the bot does not speak apart (B-58)', () => {
    expect(languageOf('Hi, I would like to book a tattoo')).toBe('en');
    expect(languageOf('Здравствуйте, хочу татуировку')).toBe('other');
    expect(languageOf('مرحبا، أريد أن أحجز موعدا للوشم')).toBe('other');
    expect(languageOf('היי, אפשר תור ב-14:00 OK?')).toBe('he');
    expect(languageOf('ok')).toBeNull();
    expect(languageOf('ok perfect thanks')).toBeNull();
  });
  it('the language the latest message that tells, else nothing (B-58)', () => {
    expect(toldLanguage(['Hi, I would like to book a tattoo', 'ok thanks'])).toBe('en');
    expect(toldLanguage(['Hi, I would like to book a tattoo', 'סבבה תודה'])).toBe('he');
    expect(toldLanguage(['ok'])).toBeNull();
    expect(toldLanguage(['Здравствуйте, хочу татуировку'])).toBeNull();
  });
});

describe('decideTurn: unclear (X9)', () => {
  it('asks again twice, then hands to staff', () => {
    expect(turn(req('choosing_slot'), NOT_UNDERSTOOD)).toEqual({ do: 'reply', reply: 'ask_again' });
    expect(turn(req('choosing_slot'), NOT_UNDERSTOOD, { unclearStreak: 1 })).toEqual({ do: 'reply', reply: 'ask_again' });
    expect(turn(req('choosing_slot'), NOT_UNDERSTOOD, { unclearStreak: 2 })).toEqual({ do: 'handoff', reason: 'unclear' });
  });
  it('counts only the unclear turns since the last one it understood', () => {
    const askedAgain = { decision: { do: 'reply', reply: 'ask_again' }, interpretation: null };
    const low = { decision: { do: 'reply', reply: 'answer' }, interpretation: { confidence: 'low' } };
    const clear = { decision: { do: 'reply', reply: 'answer' }, interpretation: { confidence: 'high' } };
    expect(unclearStreak([])).toBe(0);
    expect(unclearStreak([askedAgain, low])).toBe(2);
    expect(unclearStreak([askedAgain, clear])).toBe(1);
    expect(unclearStreak([clear, askedAgain])).toBe(0);
  });
  it('hands medical questions and requests for a person straight to staff', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'medical' }))).toEqual({ do: 'handoff', reason: 'medical' });
    expect(turn(null, read({ intent: 'wants_human' }))).toEqual({ do: 'handoff', reason: 'wants_human' });
  });
});

describe('decideTurn: a booking request', () => {
  it('moves through kind, artist and details', () => {
    expect(turn(req('choosing_kind'), read({ intent: 'choose_kind', kind: 'consultation' }))).toMatchObject({ event: 'kind_chosen', data: { kind: 'consultation' } });
    expect(turn(req('choosing_artist'), read({ intent: 'choose_artist', artist: 'מאיה' }))).toMatchObject({ event: 'artist_chosen', data: { artistId: 's2' } });
    expect(turn(req('choosing_artist'), read({ intent: 'choose_artist', artist: 'דני' }))).toEqual({ do: 'reply', reply: 'unknown_artist' });
    expect(turn(req('collecting_details'), read({ intent: 'give_details', placement: 'אמה' }))).toMatchObject({
      event: 'details_given',
      data: { details: { placement: 'אמה' } },
    });
    expect(turn(req('awaiting_estimate'), read({ intent: 'give_details', description: 'ורד' }))).toMatchObject({ event: 'details_added' });
    // Inspiration pictures were sent and the one question asked: "I don't know the size" still goes on to the artist.
    expect(turn(req('collecting_details'), read({ intent: 'other', confidence: 'low' }), { inspiredFollowUp: true })).toMatchObject({ event: 'details_given' });
    expect(turn(req('collecting_details'), read({ intent: 'other', confidence: 'low' }))).toEqual({ do: 'reply', reply: 'ask_again' });
    expect(turn(req('awaiting_estimate'), read({ intent: 'other' }))).toEqual({ do: 'reply', reply: 'waiting_for_artist' });
  });

  it('sends slot words to the slot check, and a change during confirmation back to choosing', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'propose_slot', slotText: 'ראשון ב־10' }))).toEqual({
      do: 'check_slot',
      id: 'r1',
      text: 'ראשון ב־10',
      start: null,
    });
    expect(turn(req('confirming_slot'), read({ intent: 'change_slot', slotText: 'שני' }))).toMatchObject({ event: 'slot_change_requested', slotText: 'שני' });
    expect(turn(req('awaiting_staff'), read({ intent: 'other' }))).toEqual({ do: 'reply', reply: 'still_checking' });
  });

  it('cancels, switches to a consultation and changes artist from any state that allows it', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'cancel' }))).toMatchObject({ event: 'cancelled' });
    expect(turn(req('collecting_details'), read({ intent: 'accept_consultation' }))).toMatchObject({ event: 'consultation_accepted' });
    expect(turn(req('choosing_slot'), read({ intent: 'other_artist' }))).toMatchObject({ event: 'other_artist_requested' });
  });
});

describe('decideTurn: "it is expensive" (BC-183)', () => {
  const target = { entity: 'booking_request' as const, id: 'r1' };
  const offered = (...values: string[]): BotQuestion => ({ kind: 'choose_slot', target, options: values.map((value) => ({ label: value, value })), askedAt });
  const want = (slotText?: string): BotQuestion => ({ kind: 'want_slot', target, options: [], askedAt, ...(slotText ? { slotText } : {}) });
  const haggle = read({ intent: 'haggle' });

  it('asks whether to set an appointment once a slot is what is missing, and keeps the day talked about', () => {
    expect(turn(req('choosing_slot'), haggle)).toEqual({ do: 'reply', reply: 'haggle', thenBook: {} });
    expect(turn(req('choosing_slot'), haggle, { question: offered('2026-12-30T08:00:00.000Z', '2026-12-30T14:00:00.000Z') })).toEqual({ do: 'reply', reply: 'haggle', thenBook: { slotText: '2026-12-30' } });
    expect(turn(req('choosing_slot'), haggle, { question: offered('2026-12-30T08:00:00.000Z', '2026-12-31T14:00:00.000Z') })).toMatchObject({ thenBook: {} });
    expect(turn(req('choosing_slot'), haggle, { question: want('2026-12-30') })).toMatchObject({ thenBook: { slotText: '2026-12-30' } });
  });

  it('only explains while something else is waited for, or when a day came with it', () => {
    for (const state of ['collecting_details', 'awaiting_estimate', 'confirming_slot', 'awaiting_staff'] as const) expect(turn(req(state), haggle)).toEqual({ do: 'reply', reply: 'haggle' });
    expect(turn(req('choosing_slot'), read({ intent: 'haggle', slotText: '2026-12-30' }))).toEqual({ do: 'reply', reply: 'haggle' });
    expect(turn(req('choosing_slot'), haggle, { replaces: 'a1' })).toEqual({ do: 'reply', reply: 'haggle' });
  });

  it('a yes goes on to the free times, and a no is let be', () => {
    expect(answer(want('2026-12-30'), 'כן')).toEqual({ do: 'check_slot', id: 'r1', text: '2026-12-30', start: null });
    expect(answer(want(), 'כן')).toEqual({ do: 'check_slot', id: 'r1', text: 'earliest', start: null });
    expect(answer(want(), 'לא')).toEqual({ do: 'reply', reply: 'not_now' });
    expect(turn(req('choosing_slot'), read({ intent: 'book' }), { question: want('2026-12-30') })).toMatchObject({ do: 'check_slot', text: '2026-12-30' });
    expect(turn(req('choosing_slot'), read({ intent: 'confirm', slotText: '2026-12-31' }), { question: want('2026-12-30') })).toMatchObject({ do: 'check_slot', text: '2026-12-31' });
  });
});

describe('decideTurn: answers to the open question', () => {
  const slots: BotQuestion = {
    kind: 'choose_slot',
    target: { entity: 'booking_request', id: 'r1' },
    options: [
      { label: 'א', value: '2026-12-21T08:00:00.000Z' },
      { label: 'ב', value: '2026-12-22T10:00:00.000Z' },
    ],
    askedAt,
  };
  it('checks the slot picked by number, without the model', () => {
    expect(answer(slots, '2')).toEqual({ do: 'check_slot', id: 'r1', text: null, start: '2026-12-22T10:00:00.000Z' });
  });
  it('uses the interpreter number when the answer is longer', () => {
    expect(
      decideTurn({
        ...noFiles,
        focus: req('choosing_slot'),
        appointments: [],
        question: slots,
        quick: null,
        reading: read({ intent: 'choose_option', option: 1 }),
        unclearStreak: 0,
        artists,
      }),
    ).toMatchObject({ do: 'check_slot', start: '2026-12-21T08:00:00.000Z' });
  });
  it('confirms or keeps an appointment on yes or no to the cancel question', () => {
    const q: BotQuestion = { kind: 'confirm_cancel', target: { entity: 'appointment', id: 'a1' }, options: [], askedAt, purpose: 'cancel' };
    expect(answer(q, 'כן')).toEqual({ do: 'appointment_event', id: 'a1', event: 'cancel_confirmed' });
    expect(answer(q, 'לא')).toEqual({ do: 'reply', reply: 'cancel_kept' });
  });
  it('moves a held appointment back to a request, and opens a reschedule for a confirmed one', () => {
    const q: BotQuestion = { kind: 'confirm_cancel', target: { entity: 'appointment', id: 'a1' }, options: [], askedAt, purpose: 'reschedule' };
    expect(answer(q, 'כן', { appointments: [{ id: 'a1', state: 'held' }] })).toMatchObject({ event: 'change_requested' });
    expect(answer(q, 'כן', { appointments: [{ id: 'a1', state: 'confirmed' }] })).toMatchObject({ event: 'reschedule_requested' });
  });
  it('confirms the slot on a yes', () => {
    const q: BotQuestion = { kind: 'confirm_slot', target: { entity: 'booking_request', id: 'r1' }, options: [], askedAt };
    expect(answer(q, 'סבבה')).toMatchObject({ event: 'slot_confirmed' });
    expect(answer(q, 'לא')).toMatchObject({ event: 'slot_change_requested' });
  });
});

describe('decideTurn: appointments', () => {
  const appt: Focus = { entity: 'appointment', id: 'a1', state: 'confirmed' };
  it('asks before cancelling, and asks which one when there are several (rule 3)', () => {
    expect(turn(appt, read({ intent: 'cancel' }))).toEqual({ do: 'ask', kind: 'confirm_cancel', targetId: 'a1', purpose: 'cancel' });
    expect(
      turn(appt, read({ intent: 'cancel' }), {
        appointments: [
          { id: 'a1', state: 'confirmed' },
          { id: 'a2', state: 'confirmed' },
        ],
      }),
    ).toEqual({ do: 'ask', kind: 'choose_target', targetId: null, purpose: 'cancel' });
  });
  it('lets a held appointment move without asking', () => {
    expect(turn({ entity: 'appointment', id: 'a1', state: 'held' }, read({ intent: 'reschedule' }))).toEqual({
      do: 'appointment_event',
      id: 'a1',
      event: 'change_requested',
    });
  });

  describe('files', () => {
    const held: Focus = { entity: 'appointment', id: 'a1', state: 'held' };
    it('D1, D3: any file while the deposit is open is a possible proof, whatever the text', () => {
      expect(turn(held, read({ intent: 'greeting' }), { media: 1, deposit: { id: 'd1', state: 'awaiting_form' } })).toEqual({ do: 'proof', depositId: 'd1' });
    });
    it('R17, BC-189: a photo alone with no deposit open is kept as a reference, and while details are collected it goes on with them', () => {
      expect(turn(req('choosing_artist'), NOT_UNDERSTOOD, { media: 1, textless: true })).toEqual({ do: 'reply', reply: 'reference_saved' });
      expect(turn(req('collecting_details'), NOT_UNDERSTOOD, { media: 1, textless: true })).toEqual({ do: 'request_event', id: 'r1', event: 'details_given', data: {}, picture: true });
    });
    it('D4: "did it go through?" while a proof is checked is never a yes', () => {
      expect(turn(held, read({ intent: 'paid' }), { deposit: { id: 'd1', state: 'proof_received' } })).toEqual({ do: 'reply', reply: 'proof_in_review' });
    });
  });
});

describe('decideTurn: a question while the health form is missing (Roee, 2026-12-20)', () => {
  const held: Focus = { entity: 'appointment', id: 'a1', state: 'held' };
  it('answers it, FAQ or not, and asks for the form in the same message', () => {
    expect(turn(held, read({ intent: 'question', question: 'יש חניה?' }), { formPending: true })).toEqual({ do: 'reply', reply: 'sign_form_first', appointmentId: 'a1' });
    expect(turn(held, read({ intent: 'faq', faq: 1 }), { formPending: true })).toEqual({ do: 'reply', reply: 'sign_form_first', appointmentId: 'a1' });
    expect(turn(held, read({ intent: 'faq', faq: 1 }))).toEqual({ do: 'reply', reply: 'answer' });
  });
});

describe('decideTurn: an open project (R4)', () => {
  const openProject = { id: 'p1' };
  const offer: BotQuestion = { kind: 'next_session', target: { entity: 'project', id: 'p1' }, options: [], askedAt };
  it('offers the next session first, unless a consultation was asked for', () => {
    expect(turn(null, read({ intent: 'book' }), { openProject })).toEqual({ do: 'ask', kind: 'next_session', targetId: 'p1' });
    expect(turn(null, read({ intent: 'book', kind: 'consultation' }), { openProject })).toMatchObject({ do: 'start_request' });
    expect(turn(null, read({ intent: 'book' }))).toMatchObject({ do: 'start_request' });
  });
  it('"yes" books the next session; "no" opens a request as usual', () => {
    expect(answer(offer, 'כן')).toEqual({ do: 'start_next_session', projectId: 'p1' });
    expect(answer(offer, 'לא')).toEqual({ do: 'start_request', data: {}, slotText: null });
  });
});

describe('decideTurn: back after an abandoned request (R50)', () => {
  const abandoned = { id: 'r0' };
  const offer: BotQuestion = { kind: 'resume_request', target: { entity: 'booking_request', id: 'r0' }, options: [], askedAt };
  it('a greeting or a booking wish is asked whether to continue; an open project comes first', () => {
    expect(turn(null, read({ intent: 'greeting' }), { abandoned })).toEqual({ do: 'ask', kind: 'resume_request', targetId: 'r0' });
    expect(turn(null, read({ intent: 'book' }), { abandoned })).toEqual({ do: 'ask', kind: 'resume_request', targetId: 'r0' });
    expect(turn(null, read({ intent: 'book' }), { abandoned, openProject: { id: 'p1' } })).toMatchObject({ kind: 'next_session' });
  });
  it('"yes" continues from the earlier choices; "no" starts over', () => {
    expect(answer(offer, 'כן')).toEqual({ do: 'resume_request', fromId: 'r0' });
    expect(answer(offer, 'לא')).toEqual({ do: 'start_request', data: {}, slotText: null });
  });
});

describe('decideTurn: after the studio cancelled (A20)', () => {
  it('not wanting another time goes to staff; otherwise the request is cancelled as usual', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'cancel' }), { studioCancelled: true })).toEqual({ do: 'handoff', reason: 'wants_human' });
    expect(turn(req('choosing_slot'), read({ intent: 'cancel' }))).not.toMatchObject({ do: 'handoff' });
  });
});

describe('decideTurn: the waitlist', () => {
  const wanted = '2026-12-24T11:00:00.000Z';
  it('joins on the wanted slot, tells the place when already in line, and leaves on request', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'waitlist' }), { wanted })).toEqual({ do: 'join_waitlist', start: wanted });
    expect(turn(req('choosing_slot'), read({ intent: 'waitlist' }))).toEqual({ do: 'reply', reply: 'ask_again' });
    expect(turn(null, read({ intent: 'waitlist' }), { waitlist: { id: 'w1' } })).toEqual({ do: 'reply', reply: 'waitlist_place', waitlistId: 'w1' });
    expect(turn(null, read({ intent: 'leave_waitlist' }), { waitlist: { id: 'w1' } })).toEqual({ do: 'waitlist_event', id: 'w1', event: 'left' });
  });
  it('an offer is taken with yes and refused with no', () => {
    const offer: BotQuestion = { kind: 'waitlist_offer', target: { entity: 'waitlist_entry', id: 'w1' }, options: [], askedAt };
    expect(answer(offer, 'כן')).toEqual({ do: 'waitlist_event', id: 'w1', event: 'accepted' });
    expect(answer(offer, 'לא')).toEqual({ do: 'waitlist_event', id: 'w1', event: 'declined' });
  });
});

describe('live test findings (2026-12-14)', () => {
  it('keeps a photo with a caption that asks nothing as a reference', () => {
    expect(turn(req('awaiting_estimate'), read({ intent: 'other', confidence: 'low' }), { media: 1 })).toEqual({ do: 'reply', reply: 'reference_saved' });
  });
  it('moves the slot when a waiting request is asked to move, even when read as reschedule', () => {
    expect(turn(req('awaiting_staff'), read({ intent: 'reschedule', slotText: 'רביעי באותה שעה' }))).toMatchObject({
      do: 'request_event',
      event: 'slot_change_requested',
      slotText: 'רביעי באותה שעה',
    });
  });
});

describe('details given with an unsure reading', () => {
  it('takes them instead of asking again', () => {
    expect(turn(req('collecting_details'), read({ intent: 'other', confidence: 'low', description: 'פרח לוטוס', placement: 'פרק היד', size: 5 }))).toMatchObject({
      do: 'request_event',
      event: 'details_given',
    });
  });
});

describe('decideTurn: after staff wrote (BC-084)', () => {
  const chooseSlot: BotQuestion = { kind: 'choose_slot', target: { entity: 'booking_request', id: 'r1' }, options: [], askedAt };
  it("a yes to the time staff offered checks that time and takes it, not the bot's stale question", () => {
    const yes = read({ intent: 'confirm', slotText: 'שלישי ב־14:00' });
    expect(turn(req('choosing_slot'), yes, { question: chooseSlot, staffSpokeLast: true, agreedSlot: true })).toEqual({ do: 'check_slot', id: 'r1', text: 'שלישי ב־14:00', start: null, agreed: true });
    // Without staff writing last, the same yes answers the bot's question as before.
    expect(turn(req('choosing_slot'), yes, { question: chooseSlot })).toEqual({ do: 'reply', reply: 'ask_again' });
  });
  it('a time the customer named themselves is only checked, then confirmed as usual', () => {
    expect(turn(req('choosing_slot'), read({ intent: 'propose_slot', slotText: 'שלישי ב־14:00' }), { question: chooseSlot, staffSpokeLast: true })).toEqual({ do: 'check_slot', id: 'r1', text: 'שלישי ב־14:00', start: null });
  });
  it('a yes to another time staff offered while the bot waited for a confirmation moves to it and takes it', () => {
    const confirm: BotQuestion = { kind: 'confirm_slot', target: { entity: 'booking_request', id: 'r1' }, options: [], askedAt };
    expect(turn(req('confirming_slot'), read({ intent: 'confirm', slotText: 'רביעי ב־12:00' }), { question: confirm, staffSpokeLast: true, agreedSlot: true })).toMatchObject({
      do: 'request_event',
      event: 'slot_change_requested',
      slotText: 'רביעי ב־12:00',
      agreed: true,
    });
  });
});

describe('decideTurn: moving and cancelling an appointment that exists (BC-106, BC-107)', () => {
  const start = new Date(2026, 11, 25, 10, 0);
  const mine = { id: 'a1', state: 'confirmed' as const, start, participant: null };
  const hers = { id: 'a2', state: 'confirmed' as const, start: new Date(2026, 11, 25, 13, 0), participant: 'חברה שלי שירן' };
  const appt: Focus = { entity: 'appointment', id: 'a1', state: 'confirmed' };

  it('a move with its new time goes on at once; with none it asks first', () => {
    expect(turn(appt, read({ intent: 'reschedule', slotText: '2026-12-27 14:00' }), { appointments: [mine] })).toEqual({ do: 'appointment_event', id: 'a1', event: 'reschedule_requested', slotText: '2026-12-27 14:00' });
    expect(turn(appt, read({ intent: 'reschedule', slotText: '14:00' }), { appointments: [mine] })).toMatchObject({ slotText: '2026-12-25 14:00' });
    expect(turn(appt, read({ intent: 'reschedule', slotText: '2026-12-25' }), { appointments: [mine] })).toEqual({ do: 'ask', kind: 'confirm_cancel', targetId: 'a1', purpose: 'reschedule' });
  });

  it('of two appointments, "only hers" is hers, and a new time stays with the question of which one', () => {
    const both = { appointments: [mine, hers] };
    expect(turn(appt, read({ intent: 'cancel', participant: 'שירן' }), both)).toEqual({ do: 'ask', kind: 'confirm_cancel', targetId: 'a2', purpose: 'cancel' });
    expect(turn(appt, read({ intent: 'reschedule', slotText: '2026-12-27 14:00' }), both)).toEqual({ do: 'ask', kind: 'choose_target', targetId: null, purpose: 'reschedule', slotText: '2026-12-27 14:00' });
    const q: BotQuestion = { kind: 'choose_target', target: null, options: [{ value: 'appointment:a1', label: 'x' }, { value: 'appointment:a2', label: 'y' }], askedAt, purpose: 'reschedule', slotText: '2026-12-27 14:00' };
    expect(answer(q, '2', both)).toEqual({ do: 'appointment_event', id: 'a2', event: 'reschedule_requested', slotText: '2026-12-27 14:00' });
  });

  it('a yes that names her again answers the question about her appointment, and books nothing for her', () => {
    const q: BotQuestion = { kind: 'confirm_cancel', target: { entity: 'appointment', id: 'a2' }, options: [], askedAt, purpose: 'cancel' };
    const said = { focus: appt, appointments: [mine, hers], question: q, quick: null, unclearStreak: 0, artists, ...noFiles };
    expect(decideTurn({ ...said, reading: read({ intent: 'confirm', participant: 'שירן' }) })).toEqual({ do: 'appointment_event', id: 'a2', event: 'cancel_confirmed' });
    expect(decideTurn({ ...said, reading: read({ intent: 'decline', participant: 'שירן' }) })).toEqual({ do: 'reply', reply: 'cancel_kept' });
    // With no appointment of hers, a cancel for her is never about the customer's own.
    expect(turn(appt, read({ intent: 'cancel', participant: 'שירן' }), { appointments: [mine] })).toEqual({ do: 'ask', kind: 'choose_target', targetId: null, purpose: 'cancel' });
  });

  it('while a request is open, cancelling for a person closes their request, or asks which appointment is meant', () => {
    const openRequests = [{ id: 'r1', participant: null }, { id: 'r2', participant: 'שירן' }];
    expect(turn(req('choosing_slot'), read({ intent: 'cancel', participant: 'שירן' }), { openRequests })).toEqual({ do: 'request_event', id: 'r2', event: 'cancelled', data: {} });
    expect(turn(req('choosing_slot'), read({ intent: 'cancel', participant: 'נועה' }), { openRequests, appointments: [mine] })).toMatchObject({ do: 'ask', kind: 'choose_target', purpose: 'cancel' });
  });
});

describe('the artist staff gave the appointment to (BC-199)', () => {
  const q: BotQuestion = { kind: 'artist_change', target: { entity: 'appointment', id: 'a1' }, options: [], askedAt };
  const appt: Focus = { entity: 'appointment', id: 'a1', state: 'confirmed' };
  const said = (r: Partial<Interpretation>, extra: Partial<TurnInput> = {}) => turn(appt, read(r), { question: q, ...extra });

  it('a yes is told to staff, a no goes to them', () => {
    expect(answer(q, 'כן')).toEqual({ do: 'artist_change_ok', id: 'a1' });
    expect(said({ intent: 'confirm' })).toEqual({ do: 'artist_change_ok', id: 'a1' });
    expect(answer(q, 'לא')).toEqual({ do: 'handoff', reason: 'artist_change' });
    expect(said({ intent: 'decline' })).toEqual({ do: 'handoff', reason: 'artist_change' });
  });

  it('asking for another artist, or giving up, is a no', () => {
    for (const intent of ['other_artist', 'choose_artist', 'withdraw'] as const)
      expect(said({ intent, artist: 'רואי' })).toEqual({ do: 'handoff', reason: 'artist_change' });
  });

  it('another matter is answered as such, and what is said to staff is not an answer to the bot', () => {
    expect(said({ intent: 'faq', question: 'יש חניה?' })).toEqual({ do: 'reply', reply: 'answer' });
    expect(said({ intent: 'confirm' }, { staffSpokeLast: true })).not.toMatchObject({ do: 'artist_change_ok' });
    expect(said({ intent: 'other_artist' }, { staffSpokeLast: true })).not.toMatchObject({ reason: 'artist_change' });
  });
});
