import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../platform/config/env.schema.js';
import { ModelBudgetExceededError, SpendCap } from './spend-cap.client.js';

class MemoryCap extends SpendCap {
  total = 0;
  protected override connection() {
    return {
      get: async () => String(this.total),
      incrbyfloat: async (_key: string, by: number | string) => String((this.total += Number(by))),
    } as unknown as ReturnType<SpendCap['connection']>;
  }
}

function capWith(budget: number | undefined): MemoryCap {
  const config = { get: () => budget } as unknown as ConfigService<Env, true>;
  return new MemoryCap(config);
}

// A Haiku call of 1M input and 1M output tokens costs $0.60.
const usage = {
  inputTokens: { total: 1_000_000, noCache: 1_000_000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1_000_000, text: 1_000_000, reasoning: 0 },
};

function call(cap: SpendCap) {
  const doGenerate = vi.fn(async () => ({ usage }));
  const mw = cap.middleware('claude-haiku-5-5');
  const run = () =>
    mw!.wrapGenerate!({ doGenerate, doStream: vi.fn(), params: {}, model: {} } as unknown as Parameters<
      NonNullable<NonNullable<typeof mw>['wrapGenerate']>
    >[0]);
  return { run, doGenerate };
}

describe('SpendCap', () => {
  it('adds nothing when no budget is set', () => {
    expect(capWith(undefined).middleware('claude-haiku-5-5')).toBeNull();
  });

  it('counts every call and refuses the next one once the budget is reached, without calling the model', async () => {
    const cap = capWith(1);
    const { run, doGenerate } = call(cap);
    await run();
    expect(cap.total).toBeCloseTo(0.6, 6);
    await run();
    expect(cap.total).toBeCloseTo(1.2, 6);
    await expect(run()).rejects.toBeInstanceOf(ModelBudgetExceededError);
    expect(doGenerate).toHaveBeenCalledTimes(2);
  });

  it('refuses the call when the total cannot be read', async () => {
    const cap = capWith(5);
    vi.spyOn(cap, 'spent').mockRejectedValue(new Error('redis down'));
    const { run, doGenerate } = call(cap);
    await expect(run()).rejects.toThrow('redis down');
    expect(doGenerate).not.toHaveBeenCalled();
  });
});

describe('SpendCap on the Anthropic provider', () => {
  it('counts a generateText call made through wrapLanguageModel', async () => {
    const { createAnthropic } = await import('@ai-sdk/anthropic');
    const { generateText, wrapLanguageModel } = await import('ai');
    const body = {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'text', text: 'היי ✨' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1_000_000, output_tokens: 1_000_000 },
    };
    const fetch = vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
    const cap = capWith(0.5);
    const model = wrapLanguageModel({
      model: createAnthropic({ apiKey: 'test', fetch })('claude-haiku-5-5'),
      middleware: cap.middleware('claude-haiku-5-5')!,
    });
    const first = await generateText({ model, prompt: 'x' });
    expect(first.text).toBe('היי ✨');
    expect(cap.total).toBeCloseTo(0.6, 6);
    await expect(generateText({ model, prompt: 'x', maxRetries: 0 })).rejects.toThrow('model budget reached');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
