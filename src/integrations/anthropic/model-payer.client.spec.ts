import { Logger } from '@nestjs/common';
import { generateText, wrapLanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { payerMiddleware, payingWith, type ModelPayer } from './model-payer.client.js';

function setup(fails = false) {
  const doGenerate = vi.fn(async () => {
    if (fails) throw new Error('cut');
    return {
      content: [{ type: 'text' as const, text: 'היי' }],
      finishReason: { unified: 'stop' as const, raw: undefined },
      usage: { inputTokens: { total: 1_000, noCache: 1_000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } },
      warnings: [],
    };
  });
  const model = wrapLanguageModel({ model: new MockLanguageModelV4({ doGenerate }), middleware: payerMiddleware('claude-haiku-5-5') });
  const payer = { reserve: vi.fn(async () => true), settle: vi.fn(async () => undefined) } satisfies ModelPayer;
  return { doGenerate, payer, call: () => generateText({ model, prompt: 'שלום', maxRetries: 0 }) };
}

describe('payerMiddleware', () => {
  it('sets aside the most the call can cost, then settles at what it cost', async () => {
    const { payer, call } = setup();
    await payingWith(payer, call);
    const [reserved] = payer.reserve.mock.calls[0] as unknown as [number];
    expect(payer.settle).toHaveBeenCalledWith(reserved, expect.closeTo(0.00015, 8));
    expect(reserved).toBeGreaterThan(0.00015);
  });

  it('does not make a call the payer refuses', async () => {
    const { doGenerate, payer, call } = setup();
    payer.reserve.mockResolvedValue(false);
    await expect(payingWith(payer, call)).rejects.toThrow('simulation run is over');
    expect(doGenerate).not.toHaveBeenCalled();
  });

  it('leaves what was set aside for a call that failed', async () => {
    const { payer, call } = setup(true);
    await expect(payingWith(payer, call)).rejects.toThrow('cut');
    expect(payer.reserve).toHaveBeenCalledTimes(1);
    expect(payer.settle).not.toHaveBeenCalled();
  });

  it('lets the studio call freely, and warns about a call that names no payer', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { doGenerate, call } = setup();
    await payingWith(null, call);
    expect(warn).not.toHaveBeenCalled();
    await call();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(doGenerate).toHaveBeenCalledTimes(2);
  });
});
