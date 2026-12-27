import type { ConfigService } from '@nestjs/config';
import { generateText, Output } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Env } from '../../platform/config/env.schema.js';
import { PHRASER_THINKING } from './defaults.js';
import { ModelProvider } from './model-provider.client.js';
import { ModelMeter } from './model-meter.client.js';
import type { SpendCap } from './spend-cap.client.js';

/** The shape of the phraser's answer (flows/booking-engine/reply). */
const answerSchema = z.object({ messages: z.array(z.string()), parked: z.array(z.object({ question: z.string(), topic: z.enum(['health', 'other']) })).max(2).nullable() });
const env: Partial<Env> = { ANTHROPIC_API_KEY: 'claude-key', GEMINI_API_KEY: 'gemini-key' };
const provider = () => new ModelProvider({ get: (k: keyof Env) => env[k] } as unknown as ConfigService<Env, true>, { middleware: () => null } as unknown as SpendCap, new ModelMeter());
const idOf = (model: ReturnType<ModelProvider['phraser']>) => (typeof model === 'string' ? model : model.modelId);

describe('ModelProvider (BC-182)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('words replies on Gemini and reads and translates on Claude', () => {
    const p = provider();
    expect(idOf(p.phraser())).toBe('gemini-4-hydrogen');
    for (const m of [p.interpreter(), p.catchUp(), p.translator()]) expect(idOf(m)).toMatch(/^claude-/);
  });

  it('sends Gemini the key, the thinking level and the answer schema, and reads its JSON answer', async () => {
    const answer = { messages: ['היי, מה תרצה לקעקע?'], parked: null };
    const fetched = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({
        candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(answer) }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 60, candidatesTokenCount: 5, thoughtsTokenCount: 7, totalTokenCount: 112 },
      }),
    );
    vi.stubGlobal('fetch', fetched);
    const { output, usage } = await generateText({
      model: provider().phraser(),
      system: [{ role: 'system', content: 'המדריך' }, { role: 'system', content: 'היום' }],
      prompt: 'שלום',
      output: Output.object({ schema: answerSchema }),
      providerOptions: { google: { thinkingConfig: { thinkingLevel: PHRASER_THINKING } } },
    });
    expect(output).toEqual(answer);
    // Thinking is billed as output; what was read from the cache is priced apart.
    expect(usage.outputTokens).toBe(12);
    expect(usage.inputTokenDetails.cacheReadTokens).toBe(60);
    const [url, init] = fetched.mock.calls[0];
    expect(String(url)).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('gemini-key');
    const body = JSON.parse(String(init?.body));
    expect(body.systemInstruction.parts.map((x: { text: string }) => x.text)).toEqual(['המדריך', 'היום']);
    expect(body.generationConfig).toMatchObject({ responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: PHRASER_THINKING } });
    expect(body.generationConfig.responseSchema ?? body.generationConfig.responseJsonSchema).toBeTruthy();
    expect(body.generationConfig.temperature).toBeUndefined();
  });
});
