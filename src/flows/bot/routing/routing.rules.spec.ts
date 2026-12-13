import { describe, expect, it } from 'vitest';
import type { MessageType } from '../../../generated/prisma/enums.js';
import {
  buildRouterInput,
  forcedComplexReason,
  parseRoute,
} from './routing.rules.js';

const inbound = (body: string, type: MessageType = 'text') => ({
  direction: 'inbound' as const,
  type,
  body,
});

const base = {
  state: 'AWAITING_APPOINTMENT' as const,
  hasStaffInstruction: false,
  escalated: false,
};

describe('forcedComplexReason', () => {
  it('leaves a short text in a resting state to the classifier', () => {
    expect(
      forcedComplexReason({ ...base, messages: [inbound('תודה!')] }),
    ).toBeNull();
  });

  it.each([
    'WANTS_TO_BOOK',
    'COLLECTING_INFO',
    'AWAIT_FINAL_CONFIRMATION',
  ] as const)('always sends %s to the strong model', (state) => {
    expect(
      forcedComplexReason({ ...base, state, messages: [inbound('כן')] }),
    ).toBe(`state:${state}`);
  });

  it('sends media, long texts and staff instructions to the strong model', () => {
    expect(
      forcedComplexReason({ ...base, messages: [inbound('', 'image')] }),
    ).toBe('media');
    expect(
      forcedComplexReason({ ...base, messages: [inbound('א'.repeat(300))] }),
    ).toBe('long');
    expect(
      forcedComplexReason({
        ...base,
        hasStaffInstruction: true,
        messages: [inbound('היי')],
      }),
    ).toBe('staff_instruction');
  });
});

describe('parseRoute', () => {
  it('trusts only a clear simple', () => {
    expect(parseRoute('simple')).toBe('simple');
    expect(parseRoute(' Simple.')).toBe('simple');
    expect(parseRoute('complex')).toBe('complex');
    expect(parseRoute('')).toBe('complex');
    expect(parseRoute('not simple at all')).toBe('complex');
  });
});

describe('buildRouterInput', () => {
  it('shows the last studio message and the new customer text', () => {
    const text = buildRouterInput(
      [
        { direction: 'outbound', type: 'text', body: 'התור נקבע' },
        inbound('תודה'),
      ],
      'AWAITING_APPOINTMENT',
    );
    expect(text).toContain('התור נקבע');
    expect(text).toContain('תודה');
  });
});
