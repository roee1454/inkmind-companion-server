import { MockLanguageModelV4 } from 'ai/test';
import { wrapLanguageModel, type LanguageModel } from 'ai';
import { payerMiddleware } from '../../src/integrations/anthropic/model-payer.client.js';

/** The model as production wraps it where the simulation is on: whoever pays is asked before each call (BC-091). */
const paid = (model: MockLanguageModelV4): LanguageModel => wrapLanguageModel({ model, middleware: payerMiddleware('claude-haiku-5-5') });

/** The phraser answers JSON ({messages, parked}); a test that scripts plain text means one message, and may script `message` for one. */
function asPhraserJson(text: string): string {
  if (!text.trim().startsWith('{')) return JSON.stringify({ messages: [text], parked: null });
  const { message, ...out } = JSON.parse(text) as { message?: string };
  return JSON.stringify(message === undefined ? out : { messages: [message], ...out });
}

/**
 * The booking engine's models without Anthropic: the interpreter and the phraser answer from what the test
 * queued, one entry per call, and the phraser records what it was asked.
 */
export class ScriptedModels {
  /** What each call reports it wrote; a million costs half a dollar. */
  outputTokens = 5;

  private usage = () => ({
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: this.outputTokens, text: this.outputTokens, reasoning: 0 },
  });

  /** What the booking engine's interpreter answers, one object per call, in order. */
  interpretations: object[] = [];
  /** What the interpreter was given, one prompt per call, as text. */
  interpreterPrompts: string[] = [];

  interpreter = (): LanguageModel =>
    paid(new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.interpreterPrompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(this.interpretations.shift() ?? {}) }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: this.usage(),
          warnings: [],
        };
      },
    }));

  /** What the catch-up reader answers (BC-084), one object per call, in order; a field left out is not settled. */
  catchUps: object[] = [];
  /** What the catch-up reader was given, one prompt per call, as text. */
  catchUpPrompts: string[] = [];

  catchUp = (): LanguageModel =>
    paid(new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.catchUpPrompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ kind: null, artist: null, description: null, placement: null, size: null, slot: null, ...this.catchUps.shift() }) }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: this.usage(),
          warnings: [],
        };
      },
    }));

  /** What the late reader answers (BC-187), one object per call, in order; nothing scripted is a customer who is on time. */
  lates: object[] = [];
  latePrompts: string[] = [];

  late = (): LanguageModel =>
    paid(new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.latePrompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify({ lateQuote: null, agreed: null, ...this.lates.shift() }) }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: this.usage(),
          warnings: [],
        };
      },
    }));

  /** What the booking engine's phraser writes, one text per call, in order. */
  phrasings: string[] = [];
  /** Asked to look again before a question goes to staff (BC-181), a model with nothing scripted stands by its words. */
  private lastPhrasing = 'בסדר';
  /** What the phraser was asked to say, one prompt per call, as text (the facts it may use are in it). */
  phraserPrompts: string[] = [];
  /** Runs while the phraser "thinks": what happens in the world in the middle of a turn. */
  duringPhrase: (() => Promise<void>) | null = null;

  phraser = (): LanguageModel =>
    paid(new MockLanguageModelV4({
      doGenerate: async (options) => {
        const prompt = JSON.stringify(options.prompt);
        this.phraserPrompts.push(prompt);
        if (this.duringPhrase) await this.duringPhrase();
        return {
        content: [{ type: 'text' as const, text: asPhraserJson((this.lastPhrasing = this.phrasings.shift() ?? (prompt.includes('עוד לא שלחת') ? this.lastPhrasing : 'בסדר'))) }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: this.usage(),
        warnings: [],
        };
      },
    }));

  /** What the translator writes, one English text per call, in order (B-58). */
  translations: string[] = [];
  /** The Hebrew texts the translator was given, one per call. */
  translatorInputs: string[] = [];

  translator = (): LanguageModel =>
    paid(new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.translatorInputs.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: this.translations.shift() ?? '' }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: this.usage(),
          warnings: [],
        };
      },
    }));

  reset(): void {
    this.outputTokens = 5;
    this.translations = [];
    this.translatorInputs = [];
    this.interpretations = [];
    this.interpreterPrompts = [];
    this.catchUps = [];
    this.catchUpPrompts = [];
    this.lates = [];
    this.latePrompts = [];
    this.phrasings = [];
    this.phraserPrompts = [];
    this.duringPhrase = null;
  }
}
