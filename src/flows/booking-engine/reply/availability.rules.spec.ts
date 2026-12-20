import { describe, expect, it } from 'vitest';
import { availabilityFacts, mismatchQuestion, withAvailability } from './availability.rules.js';
import type { ReplyPart } from './reply.rules.js';

const start = new Date(2027, 0, 12, 14);

describe('availability answer (BC-085)', () => {
  it('says free from the calendar, and that the time is set after the estimate, never that it is kept', () => {
    const facts = availabilityFacts({ kind: 'free', start, staffId: 's', artist: 'רואי' }).join(' ');
    expect(facts).toContain('פנוי אצל רואי');
    expect(facts).toContain('14:00');
    expect(facts).not.toMatch(/שמרתי|שריינתי/u);
  });

  it('goes first, and a turn that only asked again goes on to the missing details', () => {
    const parts: ReplyPart[] = [{ kind: 'say', what: 'ask_again', facts: [] }];
    const out = withAvailability(parts, { kind: 'free', start, staffId: 's', artist: null }, { faqAnswer: null, missing: ['גודל משוער'] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ what: 'availability_answer' });
    expect(out[0]!.kind === 'say' && out[0]!.facts.join(' ')).toContain('גודל משוער');
  });

  it('asking the hour is the one question of the message', () => {
    const parts: ReplyPart[] = [
      { kind: 'say', what: 'ask_kind', facts: [] },
      { kind: 'say', what: 'answer_question', facts: ['השאלה: חניה'] },
    ];
    const out = withAvailability(parts, { kind: 'day_open', date: '2027-01-12', partFull: false }, { faqAnswer: null, missing: [] });
    expect(out.map((p) => (p.kind === 'say' ? p.what : 'fixed'))).toEqual(['availability_answer', 'answer_question']);
  });

  it('a disagreement between the calendars goes to staff with the time and the reason', () => {
    expect(mismatchQuestion({ kind: 'mismatch', start, date: '2027-01-12', artist: 'רואי', why: 'orphan_event' })).toMatch(/14:00.*רואי.*אירוע של הסטודיו/u);
  });
});
