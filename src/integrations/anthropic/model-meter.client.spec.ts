import { generateText, wrapLanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelMeter, type MeteredCall } from './model-meter.client.js';

const model = (meter: ModelMeter) =>
  wrapLanguageModel({
    model: new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text' as const, text: 'היי' }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: {
          inputTokens: { total: 10_000, noCache: 2_000, cacheRead: 8_000, cacheWrite: undefined },
          outputTokens: { total: 400, text: 100, reasoning: 300 },
        },
        warnings: [],
      }),
    }),
    middleware: meter.middleware('gemini-4-hydrogen'),
  });

describe('ModelMeter (BC-196)', () => {
  it('says what a call used and cost, thinking included', async () => {
    const meter = new ModelMeter();
    const calls: MeteredCall[] = [];
    meter.onCall(async (c) => void calls.push(c));
    await generateText({ model: model(meter), prompt: 'x' });
    expect(calls).toEqual([
      { model: 'gemini-4-hydrogen', inputTokens: 10_000, cacheReadTokens: 8_000, cacheWriteTokens: 0, outputTokens: 400, usd: expect.closeTo(0.0066, 6) },
    ]);
  });

  it('a call that could not be counted is still answered', async () => {
    const meter = new ModelMeter();
    meter.onCall(async () => {
      throw new Error('database down');
    });
    expect((await generateText({ model: model(meter), prompt: 'x' })).text).toBe('היי');
  });
});
