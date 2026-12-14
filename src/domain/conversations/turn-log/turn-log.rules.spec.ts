import { describe, expect, it } from 'vitest';
import { botTurnEntrySchema, draftOutcome } from './turn-log.rules.js';

describe('draftOutcome', () => {
  it('tells a draft sent as is from one staff changed or dropped', () => {
    expect(draftOutcome('נתראה ביום ראשון', ' נתראה ביום ראשון ')).toEqual({ outcome: 'draft_sent', replyText: 'נתראה ביום ראשון' });
    expect(draftOutcome('נתראה ביום ראשון', 'נתראה ביום שני')).toEqual({
      outcome: 'draft_edited',
      replyText: 'נתראה ביום ראשון',
      staffText: 'נתראה ביום שני',
    });
    expect(draftOutcome('נתראה', null)).toEqual({ outcome: 'draft_discarded', replyText: 'נתראה' });
  });
});

describe('botTurnEntrySchema', () => {
  it('keeps the reading and the decision as JSON objects', () => {
    const entry = {
      conversationId: 'c1',
      messageId: null,
      focus: { entity: 'booking_request', id: 'r1', state: 'choosing_slot' },
      question: null,
      interpretation: { intent: 'propose_slot', slotText: 'ראשון' },
      decision: { do: 'check_slot', id: 'r1', text: 'ראשון', start: null },
      costUsd: 0.0001,
    };
    expect(botTurnEntrySchema.parse(entry)).toEqual(entry);
    expect(botTurnEntrySchema.safeParse({ ...entry, decision: 'x' }).success).toBe(false);
  });
});
