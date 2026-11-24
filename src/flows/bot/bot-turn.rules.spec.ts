import { describe, expect, it } from 'vitest';
import type { Message } from '../../generated/prisma/client.js';
import {
  INBOUND_MESSAGE_DEBOUNCE_MS,
  isolateBookingSession,
  isRepeatedTurn,
  latestInboundId,
  mayStillSend,
} from './bot-turn.rules.js';

const message = (id: string, at: string, direction = 'inbound') =>
  ({ id, direction, timestamp: new Date(at) }) as unknown as Message;

describe('INBOUND_MESSAGE_DEBOUNCE_MS', () => {
  it('waits ten seconds of silence before the bot answers', () => {
    expect(INBOUND_MESSAGE_DEBOUNCE_MS).toBe(10_000);
  });
});

describe('isolateBookingSession', () => {
  const messages = [
    message('a', '2026-10-01T10:00:00Z'),
    message('b', '2026-10-02T10:00:00Z'),
  ];

  it('keeps only the messages of the current booking session', () => {
    const started = new Date('2026-10-02T00:00:00Z');
    expect(isolateBookingSession(messages, started).map((m) => m.id)).toEqual([
      'b',
    ]);
  });

  it('keeps everything without a session, or when the session has no message yet', () => {
    expect(isolateBookingSession(messages, null)).toBe(messages);
    const later = new Date('2026-10-05T00:00:00Z');
    expect(isolateBookingSession(messages, later)).toBe(messages);
  });
});

describe('latestInboundId and isRepeatedTurn', () => {
  const messages = [
    message('a', '2026-10-01T10:00:00Z'),
    message('b', '2026-10-01T10:01:00Z', 'outbound'),
  ];

  it('finds the newest message the customer wrote', () => {
    expect(latestInboundId(messages)).toBe('a');
    expect(latestInboundId([])).toBeUndefined();
  });

  it('skips a turn for a message already answered, unless forced', () => {
    const answered = { lastProcessedMessageId: 'a' };
    expect(isRepeatedTurn(answered, 'a', false)).toBe(true);
    expect(isRepeatedTurn(answered, 'a', true)).toBe(false);
    expect(isRepeatedTurn(answered, 'c', false)).toBe(false);
    expect(
      isRepeatedTurn({ lastProcessedMessageId: null }, undefined, false),
    ).toBe(false);
  });
});

describe('mayStillSend', () => {
  const live = {
    conversationStatus: 'bot_active',
    conversationState: 'NEW' as const,
  };
  const fresh = {
    status: 'bot_active',
    state: 'NEW',
    isStaffCalled: false,
  } as const;

  it('sends while the conversation is still the bot’s and in the same state', () => {
    expect(mayStillSend(fresh, live)).toBe(true);
  });

  it('drops the reply when staff took over, the state moved or the conversation is gone', () => {
    expect(mayStillSend({ ...fresh, status: 'staff_handling' }, live)).toBe(
      false,
    );
    expect(mayStillSend({ ...fresh, state: 'WANTS_TO_BOOK' }, live)).toBe(
      false,
    );
    expect(mayStillSend({ ...fresh, isStaffCalled: true }, live)).toBe(false);
    expect(mayStillSend(null, live)).toBe(false);
  });

  it('lets an escalated turn answer when the bot itself called staff', () => {
    const escalated = {
      conversationStatus: 'escalated',
      staffCallReason: 'unhandled_query',
      conversationState: 'NEW' as const,
    };
    expect(
      mayStillSend(
        { status: 'escalated', state: 'NEW', isStaffCalled: true },
        escalated,
      ),
    ).toBe(true);
  });
});
