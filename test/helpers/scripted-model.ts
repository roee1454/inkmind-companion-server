import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';

const usage = () => ({
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
});

/** The phraser answers JSON ({message, needsStaff, staffQuestion}); a test that scripts plain text means the message. */
function asPhraserJson(text: string): string {
  return text.trim().startsWith('{') ? text : JSON.stringify({ message: text, needsStaff: false, staffQuestion: null });
}

/**
 * The booking engine's models without Anthropic: the interpreter and the phraser answer from what the test
 * queued, one entry per call, and the phraser records what it was asked.
 */
export class ScriptedModels {
  /** What the booking engine's interpreter answers, one object per call, in order. */
  interpretations: object[] = [];
  /** What the interpreter was given, one prompt per call, as text. */
  interpreterPrompts: string[] = [];

  interpreter = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.interpreterPrompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(this.interpretations.shift() ?? {}) }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: usage(),
          warnings: [],
        };
      },
    });

  /** What the catch-up reader answers (BC-084), one object per call, in order; nothing settled when empty. */
  catchUps: object[] = [];
  /** What the catch-up reader was given, one prompt per call, as text. */
  catchUpPrompts: string[] = [];

  catchUp = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.catchUpPrompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(this.catchUps.shift() ?? { description: null, placement: null, size: null, slot: null }) }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: usage(),
          warnings: [],
        };
      },
    });

  /** What the booking engine's phraser writes, one text per call, in order. */
  phrasings: string[] = [];
  /** What the phraser was asked to say, one prompt per call, as text (the facts it may use are in it). */
  phraserPrompts: string[] = [];
  /** Runs while the phraser "thinks": what happens in the world in the middle of a turn. */
  duringPhrase: (() => Promise<void>) | null = null;

  phraser = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.phraserPrompts.push(JSON.stringify(options.prompt));
        if (this.duringPhrase) await this.duringPhrase();
        return {
        content: [{ type: 'text' as const, text: asPhraserJson(this.phrasings.shift() ?? 'בסדר') }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: usage(),
        warnings: [],
        };
      },
    });

  /** What the translator writes, one English text per call, in order (B-58). */
  translations: string[] = [];
  /** The Hebrew texts the translator was given, one per call. */
  translatorInputs: string[] = [];

  translator = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.translatorInputs.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: 'text' as const, text: this.translations.shift() ?? '' }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: usage(),
          warnings: [],
        };
      },
    });

  reset(): void {
    this.translations = [];
    this.translatorInputs = [];
    this.interpretations = [];
    this.interpreterPrompts = [];
    this.catchUps = [];
    this.catchUpPrompts = [];
    this.phrasings = [];
    this.phraserPrompts = [];
    this.duringPhrase = null;
  }
}
