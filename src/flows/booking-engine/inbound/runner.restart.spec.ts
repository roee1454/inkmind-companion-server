import { describe, expect, it, vi } from 'vitest';
import { EngineTurnRunner } from './runner.service.js';
import { TurnSupersededError } from '../booking-engine.rules.js';

const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, s));
const row = (id: string, s: number, body: string) => ({
  id,
  direction: 'inbound',
  type: 'text',
  body,
  transcript: null,
  senderType: 'customer',
  whatsappMessageId: `w.${id}`,
  timestamp: at(s),
  createdAt: at(s),
});

/** The runner with stubs: `newer` is what the "messages after the read ones" query returns on each call. */
function setup(
  newer: { type: string; body: string }[][],
  handle: () => Promise<unknown>,
) {
  const messages = [
    row('m2', 2, 'לא, ביום שלישי'),
    row('m1', 1, 'אני רוצה תור'),
  ];
  const findMany = vi.fn(async (args: { where: { id?: unknown } }) =>
    args.where.id ? (newer.shift() ?? []) : messages,
  );
  const prisma = {
    conversation: {
      findUniqueOrThrow: vi.fn(async () => ({
        control: 'bot',
        botLevelOverride: null,
        botQuestion: null,
        language: 'he',
        customer: { name: 'Jane', phone: '+972' },
      })),
    },
    message: { findMany, count: vi.fn(async () => 0) },
    botTurn: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
  };
  const log = { end: vi.fn(async () => undefined) };
  const turns = { handle: vi.fn(handle), unsaid: vi.fn(async () => undefined) };
  const responder = {
    compose: vi.fn(async () => ({ text: 'תשובה', messages: ['תשובה'], phrased: true })),
  };
  const send = vi.fn(async () => ({ wamid: 'w.out' }));
  const runner = new EngineTurnRunner(
    prisma as never,
    {
      get: async () => ({
        botLevel: 'free',
        botScheduleMode: 'always_on',
        botActiveHours: [],
      }),
    } as never,
    turns as never,
    responder as never,
    {} as never,
    log as never,
    { record: vi.fn() } as never,
    { isConfigured: () => true, client: () => ({ sendText: send }) } as never,
    {} as never,
    { transcribePending: async () => undefined } as never,
    {} as never,
    { flooded: async () => false } as never,
    { pay: async (_phone: string, work: () => Promise<unknown>) => ({ over: false, value: await work() }) } as never,
    { markByBot: vi.fn(async () => false) } as never,
    { learnSource: async () => undefined } as never,
    { send: async () => undefined } as never,
  );
  return { runner, turns, responder, log, send, readTurns: prisma.botTurn.findMany };
}
const done = {
  turnId: 't1',
  decision: { do: 'reply', reply: 'x' },
  steps: [],
  slot: null,
  question: null,
  faqAnswer: null,
  reading: null,
};

describe('a message that arrives while the bot answers', () => {
  it('before anything is saved, starts the turn over with the new message', async () => {
    let calls = 0;
    const { runner, turns, send } = setup([], async () => {
      if (calls++ === 0) throw new TurnSupersededError();
      return done;
    });
    await runner.run('c1', at(5));
    expect(turns.handle).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('after it is saved, drops the reply, marks the turn superseded and runs again', async () => {
    const { runner, turns, send, log } = setup(
      [[{ type: 'text', body: 'ועוד דבר' }], []],
      async () => done,
    );
    await runner.run('c1', at(5));
    expect(turns.handle).toHaveBeenCalledTimes(2);
    expect(log.end).toHaveBeenCalledWith(expect.anything(), 't1', {
      outcome: 'superseded',
      replyText: 'תשובה',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('BC-189: a dropped answer leaves its message unread, so it is answered with the new one', async () => {
    const { runner, readTurns } = setup([[{ type: 'text', body: 'ועוד דבר' }], []], async () => done);
    await runner.run('c1', at(5));
    expect(readTurns).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: expect.objectContaining({ id: { notIn: [] } }) }));
    expect(readTurns).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: expect.objectContaining({ id: { notIn: ['t1'] } }) }));
  });

  it('BC-189: a dropped turn that moved the booking stays read, and the question it never asked counts as not asked', async () => {
    const asked = { ...done, decision: { do: 'request_event' }, steps: [{ entity: 'booking_requests', id: 'r1', effects: ['ask_missing_details'] }] };
    const { runner, turns, readTurns } = setup([[{ type: 'image', body: '' }], []], async () => asked);
    await runner.run('c1', at(5));
    expect(turns.unsaid).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'r1');
    expect(readTurns).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: expect.objectContaining({ id: { notIn: [] } }) }));
  });

  it('a bare thank-you does not drop the reply', async () => {
    const { runner, turns, send } = setup(
      [[{ type: 'text', body: 'תודה' }]],
      async () => done,
    );
    await runner.run('c1', at(5));
    expect(turns.handle).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('gives up restarting after two times and answers', async () => {
    const more = [{ type: 'text', body: 'עוד' }];
    const { runner, turns, send } = setup(
      [more, more, more, more],
      async () => done,
    );
    await runner.run('c1', at(5));
    expect(turns.handle).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
