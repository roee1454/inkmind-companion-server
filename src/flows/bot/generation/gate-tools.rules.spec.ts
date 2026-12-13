import { describe, expect, it } from 'vitest';
import { gateTools, type BotTools } from './generation.service.js';

describe('gateTools', () => {
  const calls: string[] = [];
  const tools = {
    a: { description: 'a', execute: () => (calls.push('a'), { ok: 1 }) },
    b: { description: 'b', execute: () => (calls.push('b'), { ok: 2 }) },
  } as unknown as BotTools;

  it('keeps every tool in the list and runs only the allowed ones', async () => {
    let allowed = ['a'];
    const gated = gateTools(tools, () => allowed) as unknown as Record<
      string,
      { execute: (i: unknown, o: unknown) => unknown }
    >;
    expect(Object.keys(gated)).toEqual(['a', 'b']);
    expect(await gated.a!.execute({}, {})).toEqual({ ok: 1 });
    expect(await gated.b!.execute({}, {})).toMatchObject({ status: 'error' });
    allowed = ['b'];
    expect(await gated.b!.execute({}, {})).toEqual({ ok: 2 });
    expect(calls).toEqual(['a', 'b']);
  });
});
