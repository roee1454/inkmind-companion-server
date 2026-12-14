import { describe, expect, it } from 'vitest';
import { acceptedEvents, defineMachine, transition, unreachableStates } from './machine.rules.js';

type Facts = { paid: boolean };
const door = defineMachine<'shut' | 'open' | 'locked' | 'gone', 'push' | 'lock' | 'burn', Facts, 'log'>({
  name: 'door',
  states: ['shut', 'open', 'locked', 'gone'],
  initial: ['shut'],
  final: ['gone'],
  on: {
    shut: {
      push: [{ to: 'open', guard: (f) => f.paid, effects: ['log'] }, { to: 'shut' }],
      lock: [{ to: 'locked', actors: ['staff'] }],
      burn: [{ to: 'gone' }],
    },
    open: { push: [{ to: 'shut' }] },
  },
});

describe('transition', () => {
  it('takes the first move whose guard holds, with its effects', () => {
    expect(transition(door, 'shut', 'push', { paid: true }, 'customer')).toEqual({
      ok: true, from: 'shut', to: 'open', effects: ['log'],
    });
    expect(transition(door, 'shut', 'push', { paid: false }, 'customer')).toMatchObject({ ok: true, to: 'shut' });
  });

  it('rejects an event the state does not accept', () => {
    expect(transition(door, 'open', 'lock', { paid: true }, 'staff')).toMatchObject({ ok: false, reason: 'event_not_accepted' });
  });

  it('rejects an actor the move does not allow', () => {
    expect(transition(door, 'shut', 'lock', { paid: true }, 'customer')).toMatchObject({ ok: false, reason: 'actor_not_allowed' });
  });

  it('never leaves a final state', () => {
    expect(transition(door, 'gone', 'push', { paid: true }, 'staff')).toMatchObject({ ok: false, reason: 'final_state' });
  });

  it('reports when no guard holds', () => {
    const m = defineMachine<'a' | 'b', 'go', Facts, never>({
      name: 'm', states: ['a', 'b'], initial: ['a'], final: [],
      on: { a: { go: [{ to: 'b', guard: (f) => f.paid }] } },
    });
    expect(transition(m, 'a', 'go', { paid: false }, 'system')).toMatchObject({ ok: false, reason: 'no_guard_holds' });
  });
});

describe('defineMachine', () => {
  it('throws on an unknown target, a final state with moves, or a hidden move', () => {
    expect(() => defineMachine<'a', 'go', Facts, never>({
      name: 'bad', states: ['a'], initial: ['a'], final: [],
      on: { a: { go: [{ to: 'z' as 'a' }] } },
    })).toThrow(/unknown state z/);
    expect(() => defineMachine<'a', 'go', Facts, never>({
      name: 'bad', states: ['a'], initial: ['a'], final: ['a'], on: { a: { go: [{ to: 'a' }] } },
    })).toThrow(/final state a has moves/);
    expect(() => defineMachine<'a', 'go', Facts, never>({
      name: 'bad', states: ['a'], initial: ['a'], final: [],
      on: { a: { go: [{ to: 'a' }, { to: 'a', guard: () => true }] } },
    })).toThrow(/hides the moves after it/);
  });
});

describe('helpers', () => {
  it('lists accepted events and unreachable states', () => {
    expect(acceptedEvents(door, 'shut')).toEqual(['push', 'lock', 'burn']);
    expect(unreachableStates(door)).toEqual([]);
  });
});
